import assert from "node:assert/strict";
import { test } from "node:test";
import { IMAGE_GONE, IMAGE_NOTICE, SIRI_IMAGE_MODEL_ID, SIRI_MODEL_ID, buildComposeBody, buildSiriBody, buildSiriImageBody, cleanSpeech, createSiriResponse, deriveSummary, describeShape, newSessionId, parseSiriRequest, sessionIdOf, splitText, stripImages, userText } from "../src/siri.mjs";
import { joinDeltas, parseFrames } from "./helpers.mjs";

const TEXT_ORDER = [
	"session.created",
	"session.response.created",
	"session.response.choices[].added",
	"session.response.choices[].items[].added",
	"session.response.choices[].items[].message.content[].added",
	"session.response.choices[].items[].message.content[].text.value.delta",
	"session.response.choices[].items[].message.content[].text.value.done",
	"session.response.choices[].items[].message.content[].done",
	"session.response.choices[].items[].done",
	"session.response.choices[].completed",
	"session.response.choices[].done",
	"session.response.done",
];

const IMAGE_ORDER = [
	"session.created",
	"session.response.created",
	"session.response.choices[].added",
	"session.response.choices[].items[].added",
	"session.response.choices[].items[].image_generator_call.in_progress",
	"session.response.choices[].items[].image_generator_call.prompt.done",
	"session.response.choices[].items[].image_generator_call.generating",
	"session.response.choices[].items[].image_generator_call.images[].added",
	"session.response.choices[].items[].image_generator_call.completed",
	"session.response.choices[].items[].done",
	"session.response.choices[].items[].added",
	"session.response.choices[].items[].message.content[].added",
	"session.response.choices[].items[].message.content[].done",
	"session.response.choices[].items[].message.content[].added",
	"session.response.choices[].items[].message.content[].text.value.delta",
	"session.response.choices[].items[].message.content[].text.value.done",
	"session.response.choices[].items[].message.content[].done",
	"session.response.choices[].items[].done",
	"session.response.choices[].completed",
	"session.response.choices[].done",
	"session.response.done",
];

function run(chunks, summary = "标题") {
	const r = createSiriResponse({ continueUrl: "https://relay.test", summary });
	return parseFrames(r.start() + chunks.map(c => r.delta(c)).join("") + r.finish());
}

test("文字回答：事件顺序与真实样本一致，且每个事件双重包装", () => {
	const frames = run(["你好", "，世界"]);
	assert.deepEqual([...new Set(frames.map(f => f.event))], TEXT_ORDER);
	for (const f of frames) {
		assert.equal(f.data.type, f.event);
		assert.ok(f.event in f.data);
	}
});

test("文字回答：ID 格式与真实样本一致；model 沿用真实值", () => {
	const frames = run(["x"]);
	const created = frames[0].data["session.created"];
	const response = frames[1].data["session.response.created"];
	assert.match(created.id, /^sess_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
	assert.match(response.id, /^resp_[0-9a-f]{32}$/);
	assert.match(frames[2].data["session.response.choices[].added"].choice.id, /^choice_[0-9a-f-]{36}$/);
	assert.equal(response.model, SIRI_MODEL_ID);
	assert.equal(created.expires_at - created.created_at, 600);
});

test("文字回答：delta 拼起来是合法 JSON，换行/引号/反斜杠正确转义", () => {
	const text = '第一行\n第二行 "引号" \\反斜杠\\ \t制表';
	const { json } = joinDeltas(run([text.slice(0, 5), text.slice(5)], "写小说夜归人"));
	assert.equal(json.content, text);
	assert.deepEqual(json.suggestions, ["", "", ""]);
	assert.equal(json.summary, "写小说夜归人");
});

test("文字回答：结尾片段格式与真实样本逐字一致", () => {
	const { raw } = joinDeltas(run(["x"], "写小说夜归人"));
	assert.ok(raw.endsWith('", "suggestions":["", "", ""], "summary": "写小说夜归人"}'));
	assert.ok(raw.startsWith('{"content":"x'));
});

test("文字回答：表情符号被拆成两个代理半字时仍能还原；空回答也是合法 JSON", () => {
	const emoji = "😀";
	assert.equal(joinDeltas(run([`a${emoji[0]}`, `${emoji[1]}b`])).json.content, `a${emoji}b`);
	assert.equal(joinDeltas(run([])).json.content, "");
});

test("文字回答：done 类事件里的完整文本都等于 delta 拼接结果", () => {
	const frames = run(["甲", "乙"]);
	const { raw } = joinDeltas(frames);
	const done = frames.find(f => f.event.endsWith("text.value.done"));
	assert.equal(done.data[done.event].value, raw);
	const last = frames.at(-1).data["session.response.done"];
	assert.equal(last.choices[0].output[0].message.content[0].text.value, raw);
	assert.equal(last.choices[0].status, "completed");
	assert.equal(last.choices[0].continue_url, "https://relay.test");
});

test("buildSiriBody：按 40 个字符切成多个 delta，拼回去与原文一致", () => {
	const text = "字".repeat(100);
	const frames = parseFrames(buildSiriBody({ text, continueUrl: "https://x.test", summary: "摘要" }));
	const { json, count } = joinDeltas(frames);
	assert.equal(json.content, text);
	assert.equal(count, 3 + 1); // 100 字切 3 段，外加结尾片段
	assert.equal(frames[1].data["session.response.created"].model, SIRI_MODEL_ID);
});

const IMAGE_URL = "https://yabuli-sh-prod.oss-cn-shanghai.aliyuncs.com/yabuli/image-generation/prod/final/siri-llm/0123456789abcdef0123456789abcdef.png";
const image = (extra = {}) => buildSiriImageBody({ url: IMAGE_URL, width: 800, height: 600, prompt: "a baby penguin", caption: "一只小企鹅", summary: "换一个小企鹅", continueUrl: "https://x.test", ...extra });

test("画图回答：21 个事件，顺序与真实样本一致，且每个事件双重包装", () => {
	const frames = parseFrames(image());
	assert.deepEqual(
		frames.map(f => f.event),
		IMAGE_ORDER,
	);
	for (const f of frames) {
		assert.equal(f.data.type, f.event);
		assert.ok(f.event in f.data);
	}
});

test("画图回答：第一个 item 是 image_generator_call，状态依次是 in_progress → generating → completed，图片地址原样带上", () => {
	const frames = parseFrames(image());
	const payload = name => frames.find(f => f.event.endsWith(name)).data[`session.response.choices[].items[].${name}`];
	assert.equal(payload("image_generator_call.in_progress").item.image_generator_call.status, "in_progress");
	assert.equal(payload("image_generator_call.prompt.done").prompt, "a baby penguin");
	assert.equal(payload("image_generator_call.generating").item.image_generator_call.status, "generating");
	assert.deepEqual(payload("image_generator_call.images[].added"), { item_index: 0, image: { url: IMAGE_URL }, choice_index: 0, index: 0 });
	const completed = payload("image_generator_call.completed").item.image_generator_call;
	assert.deepEqual([completed.tool_name, completed.status, completed.images, completed.prompt], ["image_generator", "completed", [{ url: IMAGE_URL }], "a baby penguin"]);
});

test("画图回答：第二个 item 是消息，先是图片（带宽高和描述），再是文字说明；文字是合法 JSON", () => {
	const frames = parseFrames(image());
	const done = frames.filter(f => f.event === "session.response.choices[].items[].done");
	assert.equal(done.length, 2);
	const message = done[1].data["session.response.choices[].items[].done"].item.message;
	assert.equal(message.role, "assistant");
	assert.deepEqual(message.content[0], { type: "image_generator_image", image_generator_image: { width: 800, prompt: "a baby penguin", url: IMAGE_URL, height: 600 } });
	const { raw, json, count } = joinDeltas(frames);
	assert.deepEqual(json, { content: "一只小企鹅", suggestions: ["", "", ""], summary: "换一个小企鹅" });
	assert.equal(count, 1);
	assert.equal(message.content[1].text.value, raw);
	// 文字属于第二个 item 的第二个内容
	const delta = frames.find(f => f.event.endsWith("text.value.delta")).data["session.response.choices[].items[].message.content[].text.value.delta"];
	assert.deepEqual([delta.item_index, delta.content_index], [1, 1]);
});

test("画图回答：说明里有引号和换行也不会破坏 JSON；结尾的 model 换成画图模型，output 里有两个 item", () => {
	const frames = parseFrames(image({ caption: '他说"你好"\n再见' }));
	assert.equal(joinDeltas(frames).json.content, '他说"你好"\n再见');
	const created = frames[1].data["session.response.created"];
	const final = frames.at(-1).data["session.response.done"];
	assert.equal(created.model, SIRI_MODEL_ID);
	assert.equal(final.model, SIRI_IMAGE_MODEL_ID);
	assert.deepEqual(
		final.choices[0].output.map(item => item.type),
		["image_generator_call", "message"],
	);
	assert.equal(final.choices[0].continue_url, "https://x.test");
});

test("splitText 按字符切分，不会把表情符号劈成两半", () => {
	assert.deepEqual(splitText("a😀b😀c", 2), ["a😀", "b😀", "c"]);
	assert.deepEqual(splitText("", 5), []);
});

test("parseSiriRequest：图片在前文字在后，data URL 拆成 mime 与 base64；多出来的 input_hint 之类的字段不影响", () => {
	const body = {
		input_hint: "knowledge",
		input: [
			{ type: "message", message: { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/jpeg;base64,QUJD" } }, { type: "text", text: "看看" }] } },
			{ type: "unknown" },
		],
	};
	assert.deepEqual(parseSiriRequest(body), [{ role: "user", parts: [{ type: "image", mime: "image/jpeg", data: "QUJD" }, { type: "text", text: "看看" }] }]);
});

test("parseSiriRequest：字符串 content、assistant 角色、空内容、远程图片链接", () => {
	const body = {
		input: [
			{ type: "message", message: { role: "user", content: "你好" } },
			{ type: "message", message: { role: "assistant", content: [{ type: "text", text: "嗨" }] } },
			{ type: "message", message: { role: "user", content: [{ type: "text", text: "" }] } },
			{ type: "message", message: { role: "user", content: [{ type: "image_url", image_url: { url: "https://x.test/a.png" } }] } },
		],
	};
	assert.deepEqual(
		parseSiriRequest(body).map(m => [m.role, m.parts[0].text]),
		[
			["user", "你好"],
			["assistant", "嗨"],
		],
	);
	assert.deepEqual(parseSiriRequest({}), []);
	assert.deepEqual(parseSiriRequest(null), []);
});

test("stripImages 把图片换成说明且不修改入参", () => {
	const input = [{ role: "user", parts: [{ type: "image", mime: "image/png", data: "x" }, { type: "text", text: "t" }] }];
	const out = stripImages(input);
	assert.deepEqual(out[0].parts[0], { type: "text", text: IMAGE_NOTICE });
	assert.equal(input[0].parts[0].type, "image");
	assert.deepEqual(stripImages(input, IMAGE_GONE)[0].parts[0], { type: "text", text: IMAGE_GONE });
});

test("userText / deriveSummary：去掉唤醒词、取首行、摘要最多 20 字", () => {
	const msg = t => [{ role: "user", parts: [{ type: "text", text: t }] }];
	assert.equal(userText(msg("嘿Siri让千问换一个小企鹅")), "换一个小企鹅");
	assert.equal(userText(msg("Hey Siri, 今天天气\n第二行")), "今天天气");
	assert.equal(userText([]), "");
	assert.equal(deriveSummary(msg("嘿Siri帮我写一个小说呗")), "帮我写一个小说呗");
	assert.equal(Array.from(deriveSummary(msg("一二三四五六七八九十一二三四五六七八九十多余"))).length, 20);
	assert.equal(deriveSummary([]), "对话");
});

test("describeShape 保留结构、折叠长文本（图片 base64 不会进日志）", () => {
	const shape = describeShape({ input: [{ type: "message", message: { content: [{ image_url: { url: `data:image/jpeg;base64,${"A".repeat(5000)}` } }] } }], stream: true });
	assert.equal(shape.input[0].type, "message");
	assert.equal(shape.stream, true);
	assert.match(shape.input[0].message.content[0].image_url.url, /^data:image\/j…<长度 5023>$/);
	assert.ok(!JSON.stringify(shape).includes("AAAA"));
});

test("cleanSpeech：去掉「嘿 Siri」和「问千问」「让千问」这类唤起说法，只留下真正要问的话", () => {
	const cases = {
		嘿Siri帮我问千问你是谁: "你是谁",
		"嘿Siri，问千问：明天会下雨吗": "明天会下雨吗",
		问一下千问今天几号: "今天几号",
		嘿Siri让千问换一个小企鹅: "换一个小企鹅",
		请千问写一首诗: "写一首诗",
		帮我问问通义千问大模型什么是量子纠缠: "什么是量子纠缠",
		"帮我问问千问吧，明天下雨吗": "明天下雨吗",
		用千问画一只猫: "画一只猫",
		你问千问明天的天气: "明天的天气",
		"千问，讲个笑话": "讲个笑话",
		千问帮我写一首诗: "写一首诗",
		"  嘿Siri  问千问你好": "你好",
	};
	for (const [spoken, expected] of Object.entries(cases)) assert.equal(cleanSpeech(spoken), expected, spoken);
});

test("cleanSpeech：只处理开头；把千问当话题的句子、普通的话不会被改动；去掉后什么都不剩就保持原样", () => {
	for (const text of ["千问是什么模型", "介绍一下千问", "帮我写一个小说", "问题：千问好用吗", "告诉我千问是什么", "你觉得千问怎么样", "写一首关于问千问的诗"]) assert.equal(cleanSpeech(text), text, text);
	assert.equal(cleanSpeech("嘿Siri帮我写一个小说呗"), "帮我写一个小说呗", "只去掉唤醒词");
	assert.equal(cleanSpeech("嘿Siri问千问"), "问千问", "去掉之后没有内容了，只去掉唤醒词");
	assert.equal(cleanSpeech("  问千问  "), "问千问");
	assert.equal(cleanSpeech(""), "");
});

test("parseSiriRequest：用户说的话会去掉唤起说法，助手之前的回答原样保留，纯空白的内容丢掉", () => {
	const body = {
		input: [
			{ type: "message", message: { role: "user", content: [{ type: "text", text: "嘿Siri帮我问千问你是谁" }] } },
			{ type: "message", message: { role: "assistant", content: [{ type: "text", text: "问千问：我是 Mercury" }] } },
			{ type: "message", message: { role: "user", content: "让千问讲个笑话" } },
			{ type: "message", message: { role: "user", content: [{ type: "text", text: "   " }] } },
		],
	};
	assert.deepEqual(
		parseSiriRequest(body).map(m => [m.role, m.parts[0].text]),
		[
			["user", "你是谁"],
			["assistant", "问千问：我是 Mercury"],
			["user", "讲个笑话"],
		],
	);
});

const OLD_SESSION = "sess_367748ac-1d7d-4161-ad1c-f73cd2f93715";
const follow = { id: OLD_SESSION, resumed: true };

test("追问：沿用已有的会话号，开头不再发 session.created，其余事件和首问一样；响应 / choice 编号照常新生成", () => {
	const first = run(["你好"]);
	const r = createSiriResponse({ continueUrl: "https://relay.test", summary: "标题", session: follow });
	const frames = parseFrames(r.start() + r.delta("你好") + r.finish());
	assert.deepEqual([...new Set(frames.map(f => f.event))], TEXT_ORDER.slice(1));
	assert.deepEqual(frames.map(f => f.event), first.slice(1).map(f => f.event));
	const created = frames[0].data["session.response.created"];
	const done = frames.at(-1).data["session.response.done"];
	assert.equal(created.session_id, OLD_SESSION);
	assert.equal(done.session_id, OLD_SESSION);
	assert.match(created.id, /^resp_[0-9a-f]{32}$/);
	assert.match(frames[1].data["session.response.choices[].added"].choice.id, /^choice_[0-9a-f-]{36}$/);
	assert.equal(joinDeltas(frames).json.content, "你好");
});

test("会话：给了编号但不是追问时照常发 session.created，里面就是给定的编号；不给就自己新建", () => {
	const r = createSiriResponse({ continueUrl: "https://relay.test", summary: "标题", session: { id: OLD_SESSION, resumed: false } });
	const frames = parseFrames(r.start() + r.finish());
	assert.deepEqual([...new Set(frames.map(f => f.event))], TEXT_ORDER);
	assert.equal(frames[0].data["session.created"].id, OLD_SESSION);
	assert.equal(frames[1].data["session.response.created"].session_id, OLD_SESSION);
	assert.match(run(["x"])[0].data["session.created"].id, /^sess_/);
});

test("追问：画图回答和写作工具的回答也不发 session.created，会话号沿用", () => {
	const frames = parseFrames(image({ session: follow }));
	assert.deepEqual(frames.map(f => f.event), IMAGE_ORDER.slice(1));
	assert.equal(frames[0].data["session.response.created"].session_id, OLD_SESSION);
	assert.equal(frames.at(-1).data["session.response.done"].session_id, OLD_SESSION);

	const compose = parseFrames(buildComposeBody({ text: "正文", refinements: ["甲", "乙", "丙"], continueUrl: "https://x.test", session: follow }));
	assert.equal(compose[0].event, "session.response.created");
	assert.equal(compose[0].data["session.response.created"].session_id, OLD_SESSION);
	assert.deepEqual(joinDeltas(compose).json, { body: "正文", refinements: ["甲", "乙", "丙"] });

	const text = parseFrames(buildSiriBody({ text: "答", continueUrl: "https://x.test", summary: "摘要", session: follow }));
	assert.equal(text[0].event, "session.response.created");
	assert.equal(text.some(f => f.event === "session.created"), false);
});

test("newSessionId：sess_ 加 UUID，可以注入 UUID 函数", () => {
	assert.match(newSessionId(), /^sess_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
	assert.equal(newSessionId(() => "u"), "sess_u");
});

test("sessionIdOf：从追问地址里取会话号；第一次提问和别的地址都是空字符串", () => {
	const host = "https://prod-yabuli.qianwen.com";
	assert.equal(sessionIdOf(`${host}/v1/sessions/${OLD_SESSION}/responses`), OLD_SESSION);
	assert.equal(sessionIdOf(`${host}/v1/sessions/${OLD_SESSION}/responses?stream=1`), OLD_SESSION);
	for (const url of [`${host}/v1/sessions/responses`, `${host}/v1/sessions/responses?x=1`, `${host}/v1/sessions/${OLD_SESSION}/responses/abc`, `${host}/v1/sessions//responses`, `${host}/v1/sessions`, "", undefined, null]) {
		assert.equal(sessionIdOf(url), "", String(url));
	}
});

test("联网引用卡片 annotations：有引用时在 text.value.done 与 content[].done 之间按顺序发出 annotations[].added 并写进终帧；没有时不发", () => {
	const cites = [
		{ type: "url_citation", url_citation: { index: 0, title: "来源甲", url: "https://a.example/1" } },
		{ type: "url_citation", url_citation: { index: 1, title: "来源乙", url: "https://b.example/2" } },
	];
	const frames = parseFrames(buildSiriBody({ text: "参考以下来源", continueUrl: "https://x.test", summary: "搜索", annotations: cites }));
	const events = frames.map(f => f.event);
	const vDoneIdx = events.indexOf("session.response.choices[].items[].message.content[].text.value.done");
	const cDoneIdx = events.indexOf("session.response.choices[].items[].message.content[].done");
	assert.equal(events[vDoneIdx + 1], "session.response.choices[].items[].message.content[].text.annotations[].added");
	assert.equal(events[vDoneIdx + 2], "session.response.choices[].items[].message.content[].text.annotations[].added");
	assert.equal(cDoneIdx, vDoneIdx + 3);

	const added = frames.filter(f => f.event.endsWith("text.annotations[].added")).map(f => f.data["session.response.choices[].items[].message.content[].text.annotations[].added"]);
	assert.deepEqual(
		added.map(x => [x.index, x.annotation]),
		[
			[0, cites[0]],
			[1, cites[1]],
		],
	);
	assert.deepEqual(frames[cDoneIdx].data["session.response.choices[].items[].message.content[].done"].content.text.annotations, cites);
	assert.deepEqual(frames.at(-1).data["session.response.done"].choices[0].output[0].message.content[0].text.annotations, cites);

	const plain = parseFrames(buildSiriBody({ text: "无引用", continueUrl: "https://x.test", summary: "无" }));
	assert.equal(plain.some(f => f.event.includes("annotations[].added")), false);
	assert.deepEqual(plain.at(-1).data["session.response.done"].choices[0].output[0].message.content[0].text.annotations, []);
});
