import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { KEEP_CHARS, KEEP_MESSAGES, KEEP_MS, KEEP_PHOTO_CHARS, KEEP_REASONING_CHARS, KEEP_SESSIONS, recallConversation, rememberConversation } from "../src/session.mjs";
import { IMAGE_GONE } from "../src/siri.mjs";

const say = (role, text) => ({ role, parts: [{ type: "text", text }] });
const TALK = [say("user", "你好"), say("assistant", "你好，我是你的模型")];
const stored = () => JSON.parse(surge.store.get("SiriLLMSessions"));
const photo = chars => ({ type: "image", mime: "image/jpeg", data: "A".repeat(chars) });
const withPhoto = (chars, text = "") => ({ role: "user", parts: text ? [photo(chars), { type: "text", text }] : [photo(chars)] });
const GONE = { type: "text", text: IMAGE_GONE };

test("没存过的会话、存储里是坏数据：取回来都是空数组", () => {
	surge.reset();
	assert.deepEqual(recallConversation("sess_none"), []);
	for (const garbage of ["", "oops", "5", "null", "[]", '{"sess_a":5}', '{"sess_a":{"messages":"x","t":1}}', '{"sess_a":{"messages":[]}}']) {
		surge.store.set("SiriLLMSessions", garbage);
		assert.deepEqual(recallConversation("sess_a", 10), [], garbage);
	}
});

test("存了就能取回，内容和顺序不变；再存同一个会话是覆盖，不会多出一条", () => {
	surge.reset();
	assert.equal(rememberConversation("sess_a", TALK, 1000), true);
	assert.deepEqual(recallConversation("sess_a", 1000), TALK);
	const longer = [...TALK, say("user", "再说一句"), say("assistant", "好的")];
	assert.equal(rememberConversation("sess_a", longer, 2000), true);
	assert.deepEqual(recallConversation("sess_a", 2000), longer);
	assert.deepEqual(Object.keys(stored()), ["sess_a"]);
});

test("隔了一个小时没有后续就忘掉；写入时顺手清掉别的已过期的会话", () => {
	surge.reset();
	rememberConversation("sess_old", TALK, 0);
	assert.deepEqual(recallConversation("sess_old", KEEP_MS - 1), TALK);
	assert.deepEqual(recallConversation("sess_old", KEEP_MS), []);
	rememberConversation("sess_new", TALK, KEEP_MS + 5);
	assert.deepEqual(Object.keys(stored()), ["sess_new"]);
});

test("最多记 6 段对话：淘汰最久没有回答的；再次回答的会话挪到最新", () => {
	surge.reset();
	for (let index = 0; index < KEEP_SESSIONS + 2; index++) rememberConversation(`sess_${index}`, TALK, 100 + index);
	assert.deepEqual(Object.keys(stored()), ["sess_2", "sess_3", "sess_4", "sess_5", "sess_6", "sess_7"]);
	rememberConversation("sess_2", TALK, 200);
	rememberConversation("sess_8", TALK, 201);
	assert.deepEqual(Object.keys(stored()), ["sess_4", "sess_5", "sess_6", "sess_7", "sess_2", "sess_8"]);
	assert.deepEqual(recallConversation("sess_2", 201), TALK);
	assert.deepEqual(recallConversation("sess_3", 201), []);
});

test("消息太多：丢最早的，只留最近的，并且开头一定是用户说的话", () => {
	surge.reset();
	const messages = Array.from({ length: 31 }, (_, index) => say(index % 2 ? "assistant" : "user", `第 ${index} 条`));
	rememberConversation("sess_a", messages, 1);
	const kept = recallConversation("sess_a", 1);
	assert.ok(kept.length <= KEEP_MESSAGES);
	assert.equal(kept[0].role, "user");
	assert.deepEqual(kept.at(-1), messages.at(-1));
	assert.deepEqual(kept, messages.slice(-kept.length));
});

test("字数太多：从最早的开始丢到不超限；最近的一问一答自己就超限时不存", () => {
	surge.reset();
	const chunk = "字".repeat(KEEP_CHARS / 4);
	const messages = [say("user", chunk), say("assistant", chunk), say("user", chunk), say("assistant", chunk), say("user", "短问题"), say("assistant", "短回答")];
	rememberConversation("sess_a", messages, 1);
	const kept = recallConversation("sess_a", 1);
	assert.deepEqual(kept.map(message => message.role), ["user", "assistant", "user", "assistant"]);
	assert.deepEqual(kept.at(-1), messages.at(-1));
	assert.ok(kept.reduce((sum, message) => sum + message.parts[0].text.length, 0) <= KEEP_CHARS);

	rememberConversation("sess_b", [say("user", "问"), say("assistant", "答".repeat(KEEP_CHARS + 1))], 2);
	assert.deepEqual(recallConversation("sess_b", 2), []);
	assert.ok(!("sess_b" in stored()), "放不下的对话不留空壳");
});

test("照片跟着存：追问时原样取回，位置和内容不变，不改动传入的数组", () => {
	surge.reset();
	const messages = [{ role: "user", parts: [{ type: "image", mime: "image/jpeg", data: "QUJDRA==" }] }, say("assistant", "一只猫"), say("user", "它几岁了"), say("assistant", "两岁左右")];
	rememberConversation("sess_a", messages, 1);
	assert.deepEqual(recallConversation("sess_a", 1), messages);
	assert.ok(surge.store.get("SiriLLMSessions").includes("QUJDRA=="));
	assert.equal(messages[0].parts[0].type, "image");
});

test("照片合计有上限：从最新的往回留，放不下的换成一句说明；各段对话合起来算，纯文字的对话不占额度", () => {
	surge.reset();
	const size = Math.floor(KEEP_PHOTO_CHARS / 3) + 1;
	rememberConversation("sess_a", [withPhoto(size, "甲"), say("assistant", "答")], 1);
	rememberConversation("sess_text", TALK, 2);
	rememberConversation("sess_b", [withPhoto(size, "乙1"), say("assistant", "答"), withPhoto(size, "乙2"), say("assistant", "答")], 3);
	assert.deepEqual(recallConversation("sess_a", 3)[0].parts, [GONE, { type: "text", text: "甲" }], "最早的一张放不下");
	assert.deepEqual(
		recallConversation("sess_b", 3).map(message => message.parts[0]),
		[photo(size), { type: "text", text: "答" }, photo(size), { type: "text", text: "答" }],
	);
	assert.deepEqual(recallConversation("sess_text", 3), TALK);
	assert.ok(surge.store.get("SiriLLMSessions").length < 4_000_000, "整块存储不能逼近 Surge 的 4MB 上限");
});

test("同一段对话里的照片超过额度：留最新的，最早的换成一句说明", () => {
	surge.reset();
	const size = Math.floor(KEEP_PHOTO_CHARS / 3) + 1;
	rememberConversation("sess_a", [withPhoto(size, "一"), say("assistant", "答"), withPhoto(size, "二"), say("assistant", "答"), withPhoto(size, "三"), say("assistant", "答")], 1);
	const asked = recallConversation("sess_a", 1).filter(message => message.role === "user");
	assert.deepEqual(
		asked.map(message => message.parts[0]),
		[GONE, photo(size), photo(size)],
	);
});

test("额度够用：相机照片（抓包里约 25 万字符）留得下好几张；加上文字的上限，也放得进 Surge 的 4MB", () => {
	assert.ok(KEEP_PHOTO_CHARS >= 4 * 250_000);
	assert.ok(KEEP_PHOTO_CHARS + KEEP_SESSIONS * KEEP_CHARS * 6 < 4 * 1024 * 1024, "文字按最坏的每字 6 字节（全是转义）算");
});

test("单张照片超过额度：换成一句说明，也不占额度；正好等于额度还放得下", () => {
	surge.reset();
	rememberConversation("sess_a", [withPhoto(1000), say("assistant", "甲")], 1);
	rememberConversation("sess_b", [withPhoto(KEEP_PHOTO_CHARS + 1), say("assistant", "乙")], 2);
	assert.deepEqual(recallConversation("sess_b", 2)[0].parts, [GONE]);
	assert.deepEqual(recallConversation("sess_a", 2)[0].parts, [photo(1000)], "放不下的那张没有挤掉更早的小照片");
	rememberConversation("sess_c", [withPhoto(KEEP_PHOTO_CHARS), say("assistant", "丙")], 3);
	assert.deepEqual(recallConversation("sess_c", 3)[0].parts, [photo(KEEP_PHOTO_CHARS)]);
	assert.deepEqual(recallConversation("sess_a", 3)[0].parts, [GONE], "额度被最新的一张用完");
});

test("带着照片存不进去（比如太大）：去掉照片再存一次，文字前文还在", () => {
	surge.reset();
	const { write } = globalThis.$persistentStore;
	const sizes = [];
	try {
		globalThis.$persistentStore.write = (value, key) => {
			sizes.push(value.length);
			return value.length < 10_000 && write(value, key);
		};
		assert.equal(rememberConversation("sess_a", [withPhoto(50_000, "这是什么"), say("assistant", "一只猫")], 1), true);
	} finally {
		globalThis.$persistentStore.write = write;
	}
	assert.equal(sizes.length, 2, "先带着照片存，失败了再存一次文字");
	assert.ok(sizes[0] > 50_000 && sizes[1] < 10_000);
	assert.deepEqual(recallConversation("sess_a", 1), [{ role: "user", parts: [GONE, { type: "text", text: "这是什么" }] }, say("assistant", "一只猫")]);
});

test("存储里有坏掉的旧会话（消息不是数组）：不拦着新的存进去，顺手清掉", () => {
	surge.reset();
	surge.store.set("SiriLLMSessions", JSON.stringify({ sess_bad: { t: 5, messages: "x" } }));
	assert.equal(rememberConversation("sess_a", TALK, 10), true);
	assert.deepEqual(Object.keys(stored()), ["sess_a"]);
});

test("会话号里有 __proto__ 之类的怪名字也安全：取得到自己存的，别的名字取不到，不污染对象原型", () => {
	surge.reset();
	rememberConversation("__proto__", TALK, 1);
	assert.deepEqual(recallConversation("__proto__", 1), TALK);
	for (const name of ["constructor", "toString", "hasOwnProperty"]) assert.deepEqual(recallConversation(name, 1), [], name);
	assert.equal({}.messages, undefined);
});

test("存储写不进去（返回失败或抛错）：不抛出，返回 false，之前存的不受影响", () => {
	surge.reset();
	rememberConversation("sess_a", TALK, 1);
	const { write } = globalThis.$persistentStore;
	try {
		globalThis.$persistentStore.write = () => false;
		assert.equal(rememberConversation("sess_b", TALK, 2), false);
		globalThis.$persistentStore.write = () => {
			throw new Error("boom");
		};
		assert.equal(rememberConversation("sess_b", TALK, 2), false);
	} finally {
		globalThis.$persistentStore.write = write;
	}
	assert.deepEqual(recallConversation("sess_a", 2), TALK);
	assert.deepEqual(recallConversation("sess_b", 2), []);
});

test("思考内容 reasoning：原样存入与取回、单条超长会截断并计入 KEEP_CHARS 预算", () => {
	surge.reset();
	const withReasoning = [say("user", "分析一下"), { role: "assistant", parts: [{ type: "text", text: "结论" }], reasoning: "思".repeat(KEEP_REASONING_CHARS + 500) }];
	assert.equal(rememberConversation("sess_r", withReasoning, 100), true);
	const recalled = recallConversation("sess_r", 100);
	assert.equal(recalled[1].reasoning.length, KEEP_REASONING_CHARS);
	assert.equal(withReasoning[1].reasoning.length, KEEP_REASONING_CHARS + 500, "不改动传入对象");

	// 大量 reasoning 也要计入 KEEP_CHARS：超过 2.4 万字时会从最早的回合丢弃
	const rChunk = "想".repeat(KEEP_REASONING_CHARS);
	const longTalk = [];
	for (let i = 0; i < 8; i++) {
		longTalk.push(say("user", `第${i}问`), { role: "assistant", parts: [{ type: "text", text: `第${i}答` }], reasoning: rChunk });
	}
	assert.equal(rememberConversation("sess_budget", longTalk, 200), true);
	const budgetKept = recallConversation("sess_budget", 200);
	const totalChars = budgetKept.reduce((s, m) => s + m.parts[0].text.length + (m.reasoning?.length ?? 0), 0);
	assert.ok(totalChars <= KEEP_CHARS, `应受 KEEP_CHARS 限制：${totalChars}`);
	assert.equal(budgetKept[0].role, "user");
	assert.equal(budgetKept.at(-1).parts[0].text, "第7答");
});

test("照片与 reasoning 共存：同时保留照片和思考内容，照片超限降级时也完整保留 reasoning", () => {
	surge.reset();
	const talk = [withPhoto(1200, "看看这张图"), { role: "assistant", parts: [{ type: "text", text: "分析结果" }], reasoning: "推理链" }];
	assert.equal(rememberConversation("sess_combo", talk, 10), true);
	assert.deepEqual(recallConversation("sess_combo", 10), talk);

	const { write } = globalThis.$persistentStore;
	try {
		globalThis.$persistentStore.write = (value, key) => value.length < 10_000 && write(value, key);
		const bigTalk = [withPhoto(50_000, "大图"), { role: "assistant", parts: [{ type: "text", text: "结论" }], reasoning: "重要思考" }];
		assert.equal(rememberConversation("sess_fallback", bigTalk, 20), true);
	} finally {
		globalThis.$persistentStore.write = write;
	}
	assert.deepEqual(recallConversation("sess_fallback", 20), [
		{ role: "user", parts: [GONE, { type: "text", text: "大图" }] },
		{ role: "assistant", parts: [{ type: "text", text: "结论" }], reasoning: "重要思考" },
	]);
});
