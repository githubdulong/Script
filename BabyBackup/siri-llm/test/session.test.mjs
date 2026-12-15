import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { KEEP_CHARS, KEEP_MESSAGES, KEEP_MS, KEEP_SESSIONS, recallConversation, rememberConversation } from "../src/session.mjs";
import { IMAGE_GONE } from "../src/siri.mjs";

const say = (role, text) => ({ role, parts: [{ type: "text", text }] });
const TALK = [say("user", "你好"), say("assistant", "你好，我是你的模型")];
const stored = () => JSON.parse(surge.store.get("SiriLLMSessions"));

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

test("图片不留：换成一句说明，原始数据不会写进存储，也不改动传入的数组", () => {
	surge.reset();
	const messages = [{ role: "user", parts: [{ type: "image", mime: "image/jpeg", data: "QUJDRA==" }, { type: "text", text: "这是什么" }] }, say("assistant", "一只猫")];
	rememberConversation("sess_a", messages, 1);
	assert.deepEqual(recallConversation("sess_a", 1)[0].parts, [{ type: "text", text: IMAGE_GONE }, { type: "text", text: "这是什么" }]);
	assert.ok(!surge.store.get("SiriLLMSessions").includes("QUJDRA"));
	assert.equal(messages[0].parts[0].type, "image");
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
