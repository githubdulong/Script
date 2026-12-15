import assert from "node:assert/strict";
import { test } from "node:test";
import { SIRI_MODEL_ID, buildComposeBody, buildSiriBody, cleanSpeech, createSiriResponse, detectRequest, parseSiriRequest } from "../src/siri.mjs";
import { composeBody, joinDeltas, parseFrames, siriBody } from "./helpers.mjs";

/** 真实的 Siri 对话请求里和「种类」有关的部分（来自抓包） */
const chatRequest = {
	configuration: { response_configuration_group_id: "siri.multimodal.noRTI" },
	response_format: { type: "json_schema", json_schema: { content_property: "content", name: "response", strict: true } },
	input: [{ type: "message", message: { role: "user", content: [{ type: "text", text: "你好" }] } }],
};

test("detectRequest：Siri 对话是 chat，正文放在 content；写作工具的撰写是 compose，正文放在 body", () => {
	assert.deepEqual(detectRequest(chatRequest), { mode: "chat", contentKey: "content" });
	assert.deepEqual(detectRequest(composeBody([{ type: "text", text: "你好" }])), { mode: "compose", contentKey: "body" });
});

test("detectRequest：两个信号（group id 和 content_property）有一个指向撰写就算撰写；都没有就是 chat", () => {
	assert.deepEqual(detectRequest({ configuration: { response_configuration_group_id: "compose_none" } }), { mode: "compose", contentKey: "body" }, "只有 group id");
	assert.deepEqual(detectRequest({ configuration: { response_configuration_group_id: "COMPOSE_formal" } }), { mode: "compose", contentKey: "body" }, "group id 不分大小写，后缀随便");
	assert.deepEqual(detectRequest({ response_format: { json_schema: { content_property: "body" } } }), { mode: "compose", contentKey: "body" }, "只有 content_property");
	assert.deepEqual(detectRequest({ response_format: { json_schema: { content_property: "text" } } }), { mode: "compose", contentKey: "text" }, "正文放在别的键里，就用那个键");
	assert.deepEqual(detectRequest({ configuration: { response_configuration_group_id: "compose_none" }, response_format: { json_schema: { content_property: "article" } } }), { mode: "compose", contentKey: "article" });
	for (const body of [undefined, null, {}, [], "text", 5, { configuration: {} }, { response_format: { json_schema: { content_property: "" } } }, { response_format: { json_schema: { content_property: 7 } } }, { configuration: { response_configuration_group_id: 7 } }]) {
		assert.deepEqual(detectRequest(body), { mode: "chat", contentKey: "content" }, JSON.stringify(body));
	}
	assert.deepEqual(detectRequest({ configuration: { response_configuration_group_id: "siri.compose" } }), { mode: "chat", contentKey: "content" }, "只看 group id 的开头");
});

test("parseSiriRequest：写作工具里是打字输入的要求，clean 为 false 时一个字都不改；默认仍然清理唤起说法", () => {
	const body = siriBody([{ type: "text", text: "嘿Siri 帮我问千问写一封请假邮件" }]);
	assert.equal(parseSiriRequest(body)[0].parts[0].text, "写一封请假邮件");
	assert.equal(parseSiriRequest(body, { clean: true })[0].parts[0].text, "写一封请假邮件");
	assert.equal(parseSiriRequest(body, { clean: false })[0].parts[0].text, "嘿Siri 帮我问千问写一封请假邮件");
	assert.equal(cleanSpeech("嘿Siri 帮我问千问写一封请假邮件"), "写一封请假邮件");
});

const history = (assistantText, extra = []) => ({
	input: [
		{ type: "message", message: { role: "user", content: [{ type: "text", text: "写个请假条" }] } },
		{ type: "message", message: { role: "assistant", content: [{ type: "text", text: assistantText }] } },
		...extra,
	],
});

test("parseSiriRequest：客户端带回来的「之前的回答」是我们返回过的 JSON 时，还原成正文（写作工具的 body、Siri 的 content 都一样）", () => {
	const compose = history(JSON.stringify({ body: "老板：\n我想请假。", refinements: ["甲", "乙", "丙"] }));
	assert.deepEqual(
		parseSiriRequest(compose, { clean: false }).map(m => [m.role, m.parts[0].text]),
		[
			["user", "写个请假条"],
			["assistant", "老板：\n我想请假。"],
		],
	);
	const chat = history('{"content":"你好呀","suggestions":["","",""],"summary":"问候"}');
	assert.equal(parseSiriRequest(chat)[1].parts[0].text, "你好呀");
	const padded = history(`  \n${JSON.stringify({ body: "正文", refinements: [] })}\n  `);
	assert.equal(parseSiriRequest(padded, { clean: false })[1].parts[0].text, "正文", "前后有空白也认");
	assert.equal(parseSiriRequest(history('{"body":"","refinements":["a"]}'), { clean: false })[1], undefined, "还原成空字符串的回答和别的空内容一样被丢掉");
});

test("parseSiriRequest：形状对不上的 JSON、用户的话、普通文字都原样保留（不会误伤用户让模型写的 JSON）", () => {
	for (const text of [
		'{"body":"只有 body，没有 refinements"}',
		'{"body":"x","refinements":"不是数组"}',
		'{"content":"只有 content"}',
		'{"content":"x","suggestions":"不是数组","summary":5}',
		'{"body":5,"refinements":[]}',
		'{"name":"别的 JSON","value":1}',
		'["body","refinements"]',
		"{坏掉的 JSON",
		'{"body":"x","refinements":[]} 后面还有字',
		"普通的回答",
	]) {
		assert.equal(parseSiriRequest(history(text), { clean: false })[1].parts[0].text, text, text);
	}
	// 用户自己说的话从来不还原，即使它长得像我们的 JSON
	const echo = '{"body":"用户贴的","refinements":[]}';
	const user = { input: [{ type: "message", message: { role: "user", content: [{ type: "text", text: echo }] } }] };
	assert.equal(parseSiriRequest(user, { clean: false })[0].parts[0].text, echo);
	assert.equal(parseSiriRequest(user)[0].parts[0].text, echo);
});

test("createSiriResponse：可以换放正文的键和正文之后的成员；不换时和以前完全一样", () => {
	const make = options => {
		const r = createSiriResponse({ continueUrl: "https://x.test", now: () => 1, uuid: () => "00000000-0000-4000-8000-000000000000", ...options });
		return joinDeltas(parseFrames(r.start() + r.delta("你好") + r.finish()));
	};
	assert.equal(make({ summary: "标题" }).raw, '{"content":"你好", "suggestions":["", "", ""], "summary": "标题"}');
	assert.equal(make({ contentKey: "body", rest: ', "refinements":["甲"]' }).raw, '{"body":"你好", "refinements":["甲"]}');
	assert.deepEqual(make({ contentKey: "text", rest: "" }).json, { text: "你好" });
});

test("buildComposeBody：全部 delta 拼起来就是 {body, refinements}，格式和真实响应一样；事件和 Siri 文字回答是同一套", () => {
	const frames = parseFrames(buildComposeBody({ text: "尊敬的老板：\n我想请假一天。", refinements: ["改成更简短的版本", "换成更正式的语气", "改成要点列表"], continueUrl: "https://example.test" }));
	const joined = joinDeltas(frames);
	assert.deepEqual(joined.json, { body: "尊敬的老板：\n我想请假一天。", refinements: ["改成更简短的版本", "换成更正式的语气", "改成要点列表"] });
	assert.deepEqual(Object.keys(joined.json), ["body", "refinements"]);
	assert.equal(joined.raw, '{"body":"尊敬的老板：\\n我想请假一天。", "refinements":["改成更简短的版本", "换成更正式的语气", "改成要点列表"]}');

	const chatFrames = parseFrames(buildSiriBody({ text: "你好", continueUrl: "https://example.test", summary: "标题" }));
	assert.deepEqual(
		frames.map(f => f.event),
		chatFrames.map(f => f.event),
		"和文字回答的事件顺序一样（正文都只有一个 delta 时）",
	);
	assert.equal(frames.at(-1).data["session.response.done"].model, SIRI_MODEL_ID);
	assert.equal(frames[2].data["session.response.choices[].added"].choice.continue_url, "https://example.test");
});

test("buildComposeBody：引号、反斜杠、换行、emoji 都能正确转义，长正文按 40 个字符切成多段仍能拼回原文", () => {
	const body = `他说："你好"\\n不是换行\n第二行\t制表符 ${"😀".repeat(3)} ${"很长的一段话。".repeat(30)}`;
	const frames = parseFrames(buildComposeBody({ text: body, refinements: ['带"引号"的建议', "带\\反斜杠的建议", "普通建议"], continueUrl: "https://x.test" }));
	const joined = joinDeltas(frames);
	assert.equal(joined.json.body, body);
	assert.deepEqual(joined.json.refinements, ['带"引号"的建议', "带\\反斜杠的建议", "普通建议"]);
	assert.ok(joined.count > 5, "切成了多段");
	// 每一段 delta 的文字都不会把一个 emoji 切成两半
	for (const frame of frames.filter(f => f.event.endsWith("text.value.delta"))) assert.ok(!/[\ud800-\udbff]$|^[\udc00-\udfff]/.test(frame.data[frame.event].delta));
});

test("buildComposeBody：正文是空的也能生成合法的 JSON；放正文的键可以换", () => {
	assert.deepEqual(joinDeltas(parseFrames(buildComposeBody({ text: "", refinements: ["", "", ""], continueUrl: "https://x.test" }))).json, { body: "", refinements: ["", "", ""] });
	assert.deepEqual(joinDeltas(parseFrames(buildComposeBody({ text: "内容", refinements: ["甲"], continueUrl: "https://x.test", contentKey: "article" }))).json, { article: "内容", refinements: ["甲"] });
});
