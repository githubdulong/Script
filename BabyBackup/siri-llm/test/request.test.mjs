import assert from "node:assert/strict";
import { test } from "node:test";
import { setInput, surge } from "./surge-global.mjs";
import { bytesToBase64 } from "../src/bytes.mjs";
import { BLANK_REFINEMENTS, DEFAULT_COMPOSE_PROMPT, DEFAULT_REFINEMENTS, composeSystem } from "../src/compose.mjs";
import { defaultSystemPrompt } from "../src/config.mjs";
import { IMAGE_HOST, IMAGE_PATH, SIRI_HOST } from "../src/constants.mjs";
import { MAX_IMAGE_BYTES } from "../src/image.mjs";
import { run } from "../src/main.mjs";
import { run as serveImage } from "../src/serve-image.mjs";
import { DEFAULT_PROVIDER, DEEPSEEK_WEB_TOOLS } from "../src/providers.mjs";
import { IMAGE_GONE, IMAGE_NOTICE, SIRI_VISION_MODEL_ID } from "../src/siri.mjs";
import { DEFAULT_VISION_PROMPT, noVisionText } from "../src/vision.mjs";
import { AGENTS, argString, composeBody, fakeJpeg, fakePng, joinDeltas, parseFrames, reply, siriBody, startFakeProvider, startUpstream, visionBody } from "./helpers.mjs";

const IMG = { type: "image_url", image_url: { url: "data:image/jpeg;base64,QUJDRA==" } };
const ask = (text = "嘿Siri你好") => siriBody([{ type: "text", text }]);
const openaiReply = content => ({ choices: [{ message: { role: "assistant", content } }] });
const toolCall = args => ({ choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "generate_image", arguments: JSON.stringify(args) } }] } }] });

/** 触发一次请求脚本，返回 $done 的参数与解析好的 Siri 响应；不传 body 时用默认的一句问话，传 undefined 表示「没有请求体」；不传 url 时是第一次提问的地址 */
async function trigger({ args, headers, url, ...rest }) {
	const body = "body" in rest ? rest.body : ask();
	surge.done.length = 0;
	setInput({ body, argument: argString(args), headers, url });
	await run();
	assert.equal(surge.done.length, 1, "$done 必须恰好调用一次");
	assert.deepEqual(surge.blocked, [], "测试不能访问外网");
	const out = surge.done[0];
	if (!out.response) return { out };
	assert.equal(out.response.status, 200);
	assert.match(out.response.headers["Content-Type"], /text\/event-stream/);
	const frames = parseFrames(out.response.body);
	return { out, frames, ...joinDeltas(frames) };
}

const state = () => JSON.parse(surge.store.get("SiriLLM"));
/** 实际发给模型的系统提示词 = 内置（或自定义）的提示词 + 每次请求自动附上的「当前时间」一行 */
const NOW_LINE = /^\n\n当前时间：\d{4}年\d{1,2}月\d{1,2}日 星期[日一二三四五六] \d{2}:\d{2}（UTC[+-]\d+(?::\d{2})?(?:，[^）]+)?）(?:，农历[^。]+)?。$/;
const expectSystem = (actual, prompt) => {
	assert.ok(actual.startsWith(prompt), "系统提示词应该以内置（或自定义）的提示词开头");
	assert.match(actual.slice(prompt.length), NOW_LINE);
};
/** 用本地假上游当「中转」的参数 */
const relayArgs = (up, extra = {}) => ({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m-1", RelayKey: "k-123", ...extra });
const imageUrlOf = frames => frames.find(f => f.event.endsWith("image_generator_call.images[].added")).data["session.response.choices[].items[].image_generator_call.images[].added"].image.url;

test("中转（OpenAI 格式）：请求正确、回答被包成 Siri 事件、状态被记录", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("你好，世界！")));
	t.after(() => up.close());
	surge.reset();
	const { json, frames } = await trigger({ args: relayArgs(up) });
	assert.equal(json.content, "你好，世界！");
	assert.equal(json.summary, "你好");
	assert.equal(frames.at(-1).event, "session.response.done");

	const [req] = up.requests;
	assert.equal(req.url, "/v1/chat/completions");
	assert.equal(req.headers.authorization, "Bearer k-123");
	assert.equal(req.body.model, "m-1");
	assert.equal(req.body.stream, false);
	expectSystem(req.body.messages[0].content, defaultSystemPrompt(false));
	assert.deepEqual(req.body.messages[1], { role: "user", content: "你好" });
	assert.ok(!("tools" in req.body), "没配画图就不带工具");

	const saved = state();
	assert.equal(saved.ok, 1);
	assert.equal(saved.fail, 0);
	assert.deepEqual([saved.last.ok, saved.last.kind, saved.last.provider, saved.last.model, saved.last.chars], [true, "text", "relay", "m-1", 6]);
});

test("官方服务商按预设地址请求：Grok", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("来自 Grok")));
	t.after(() => up.close());
	surge.reset();
	surge.route = url => url.replace("https://api.x.ai", up.url);
	const { json } = await trigger({ args: { Provider: "grok", GrokKey: "xai-9", GrokModel: "grok-test" } });
	assert.equal(json.content, "来自 Grok");
	assert.equal(up.requests[0].url, "/v1/chat/completions");
	assert.equal(up.requests[0].headers.authorization, "Bearer xai-9");
	assert.equal(up.requests[0].body.model, "grok-test");
});

test("官方服务商按预设地址请求：Claude（x-api-key，不带 Authorization）", async t => {
	const up = await startUpstream((_, res) => reply(res, { type: "message", content: [{ type: "text", text: "来自 Claude" }] }));
	t.after(() => up.close());
	surge.reset();
	surge.route = url => url.replace("https://api.anthropic.com", up.url);
	const { json } = await trigger({ args: { Provider: "claude", ClaudeKey: "sk-ant-9" } });
	assert.equal(json.content, "来自 Claude");
	const [req] = up.requests;
	assert.equal(req.url, "/v1/messages");
	assert.equal(req.headers["x-api-key"], "sk-ant-9");
	assert.equal(req.headers["anthropic-version"], "2023-06-01");
	assert.equal(req.headers.authorization, undefined);
	assert.equal(req.body.max_tokens, 16000);
	expectSystem(req.body.system, defaultSystemPrompt(false));
});

test("看图：deepseek-flash（开启思考并允许识图）和 Gemini 收到图片，deepseek-v4-pro（关思考且不能识图）收到文字说明", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("ok")));
	t.after(async () => {
		surge.route = url => url;
		await up.close();
	});
	surge.reset();
	const body = siriBody([IMG, { type: "text", text: "这是什么" }]);
	const image = { type: "image_url", image_url: { url: "data:image/jpeg;base64,QUJDRA==" } };

	surge.route = url => url.replace("https://api.deepseek.com", up.url);
	await trigger({ body, args: { Provider: "deepseek", DeepSeekKey: "sk-d" } });
	assert.equal(up.requests[0].body.model, "deepseek-flash");
	assert.deepEqual(up.requests[0].body.messages[1].content[0], image);
	assert.equal(up.requests[0].body.thinking, undefined, "deepseek-flash 不再强关思考");

	await trigger({ body, args: { Provider: "deepseek", DeepSeekKey: "sk-d", DeepSeekModel: "deepseek-v4-pro" } });
	assert.equal(up.requests[1].body.messages[1].content, `${IMAGE_NOTICE}\n这是什么`);
	assert.deepEqual(up.requests[1].body.thinking, { type: "disabled" });
	assert.ok(!JSON.stringify(up.requests[1].body).includes("QUJDRA"), "图片数据不能发给不识图的模型");

	surge.route = url => url.replace("https://generativelanguage.googleapis.com", up.url);
	await trigger({ body, args: { Provider: "gemini", GeminiKey: "AIza-g" } });
	assert.equal(up.requests[2].url, "/v1beta/openai/chat/completions");
	assert.equal(up.requests[2].body.model, "gemini-3.5-flash-lite");
	assert.deepEqual(up.requests[2].body.messages[1].content[0], image);
});

test("GPT：默认的 gpt-6-luna 带 reasoning_effort none 和画图工具；换成 gpt-6.2-sol 就不带 none", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("ok")));
	t.after(() => up.close());
	surge.reset();
	surge.route = url => url.replace("https://api.openai.com", up.url);
	const args = { Provider: "openai", OpenAIKey: "sk-o", ImageProvider: "openai" };

	await trigger({ args });
	assert.deepEqual([up.requests[0].body.model, up.requests[0].body.reasoning_effort, up.requests[0].body.tools?.length], ["gpt-6-luna", "none", 1]);

	await trigger({ args: { ...args, OpenAIModel: "gpt-6.2-sol" } });
	assert.deepEqual([up.requests[1].body.model, up.requests[1].body.reasoning_effort], ["gpt-6.2-sol", undefined]);
});

test("配置没填好：不发请求，把原因分行显示在 Siri 里，并记为失败", async () => {
	surge.reset();
	const { json } = await trigger({ args: { Provider: "grok", GrokKey: "" } });
	assert.equal(json.content, "还没配置好\n原因：Grok 的密钥（GrokKey）没填。\n处理：请在 Surge 的模块参数里补上。");
	assert.equal(surge.calls.length, 0);
	assert.equal(state().fail, 1);
	assert.equal(state().last.ok, false);
});

test("上游报错 / 连不上：错误分行显示在 Siri 里，累计失败次数", async t => {
	const up = await startUpstream((_, res) => reply(res, { error: { message: "Incorrect API key" } }, 401));
	t.after(() => up.close());
	surge.reset();
	const bad = await trigger({ args: relayArgs(up) });
	assert.equal(bad.json.content, "请求失败\n服务商：中转 · m-1\n原因：上游返回 401：Incorrect API key");

	const down = await trigger({ args: { Provider: "relay", RelayURL: "http://127.0.0.1:1/v1", RelayModel: "m" } });
	assert.match(down.json.content, /^请求失败\n服务商：中转 · m\n原因：连不上模型服务/);
	assert.deepEqual([state().ok ?? 0, state().fail], [0, 2]);
});

test("上游忙（503）：隔 1 秒自动重发一次，第二次成功就照常回答；两次都忙才显示「上游返回 503」", async t => {
	let busy = 0;
	const up = await startUpstream((_, res) => (busy-- > 0 ? reply(res, { error: { code: 503, message: "high demand", status: "UNAVAILABLE" } }, 503) : reply(res, openaiReply("好的"))));
	t.after(() => up.close());
	surge.reset();
	const original = console.log;
	const logs = [];
	console.log = (...args) => logs.push(args.join(" "));
	let ok;
	let failed;
	try {
		const args = relayArgs(up, { LogLevel: "INFO" });
		busy = 1;
		ok = await trigger({ args });
		busy = 2;
		failed = await trigger({ args });
	} finally {
		console.log = original;
	}
	assert.equal(ok.json.content, "好的");
	assert.equal(failed.json.content, "请求失败\n服务商：中转 · m-1\n原因：上游返回 503：high demand");
	assert.equal(up.requests.length, 4, "每次提问最多重发一次");
	assert.deepEqual([state().ok, state().fail], [1, 1]);
	assert.equal(logs.filter(line => line.includes("上游回 503（太忙），1 秒后重发一次")).length, 2, "日志里写明重发过");
});

test("模型返回空内容：显示提示并记为失败", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("   ")));
	t.after(() => up.close());
	surge.reset();
	const { json } = await trigger({ args: relayArgs(up) });
	assert.equal(json.content, "请求失败\n服务商：中转 · m-1\n原因：模型没有返回内容。");
	assert.equal(state().last.ok, false);
});

test("看不懂的请求（不是 JSON / 没有消息 / 没有请求体）原样放行，不调用模型，并弹一条通知", async () => {
	surge.reset();
	const bodies = ["不是 JSON", JSON.stringify({ input: [] }), JSON.stringify({ hello: 1 }), undefined];
	for (const [index, body] of bodies.entries()) {
		const { out } = await trigger({ body, args: { Provider: "grok", GrokKey: "k" } });
		assert.deepEqual(out, {});
		assert.equal(surge.notifications.length, index + 1, "每放行一条请求，弹一条通知");
	}
	assert.equal(surge.calls.length, 0);
	for (const note of surge.notifications) {
		assert.deepEqual([note.title, note.subtitle], ["Siri 大模型", "请求格式看不懂，已交给千问"]);
		assert.equal(note.body, "这条请求不是预期的 Siri 对话，没有用你的模型。\n把日志等级调到 DEBUG 再问一次，日志里会有请求的结构。");
		assert.equal(note.options, undefined, "没有点击动作");
	}
	assert.ok(!JSON.stringify(surge.notifications).includes("不是 JSON"), "通知里不写请求的内容");
});

test("通知只用在「请求交给了千问」的时候：正常回答、模型报错、没配好都显示在 Siri 里，不弹通知", async t => {
	const up = await startUpstream((req, res) => (req.body.messages.at(-1).content === "出错" ? reply(res, { error: { message: "密钥无效" } }, 401) : reply(res, openaiReply("好的"))));
	t.after(() => up.close());
	surge.reset();
	await trigger({ args: relayArgs(up) });
	await trigger({ args: relayArgs(up), body: ask("出错") });
	await trigger({ args: { Provider: "grok" } });
	assert.equal(state().ok, 1);
	assert.equal(state().fail, 2);
	assert.deepEqual(surge.notifications, []);
});

/** 让 $persistentStore.write 在写某个键时抛出指定的错误，返回还原函数 */
function breakStoreWrite(key, error) {
	const write = globalThis.$persistentStore.write;
	globalThis.$persistentStore.write = (data, name) => {
		if (name === key) throw error;
		return write(data, name);
	};
	return () => {
		globalThis.$persistentStore.write = write;
	};
}

test("脚本自己出了意外：请求原样放行，弹通知说明原因（截短），详细情况在日志里", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("好的")));
	t.after(() => up.close());
	surge.reset();
	const restore = breakStoreWrite("SiriLLM", new Error(`存储写不进去${"。".repeat(200)}`));
	try {
		const { out } = await trigger({ args: relayArgs(up) });
		assert.deepEqual(out, {}, "放行");
		assert.equal(surge.notifications.length, 1);
		const note = surge.notifications[0];
		assert.deepEqual([note.title, note.subtitle], ["Siri 大模型", "脚本出错，请求已交给千问"]);
		assert.equal(note.body, `原因：存储写不进去${"。".repeat(80 - "存储写不进去".length)}\n详细情况看 Surge 的日志。`);
	} finally {
		restore();
	}
});

test("意外是 JSON 解析错误时，通知里不写原文（V8 的说明里会带上一段原文，通知可能显示在锁屏上）", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("好的")));
	t.after(() => up.close());
	surge.reset();
	const restore = breakStoreWrite("SiriLLM", new SyntaxError(`Unexpected token '你', "你好，我的银行卡号" is not valid JSON`));
	try {
		const { out } = await trigger({ args: relayArgs(up) });
		assert.deepEqual(out, {});
		assert.equal(surge.notifications[0].body, "原因：数据格式有误\n详细情况看 Surge 的日志。");
		assert.ok(!JSON.stringify(surge.notifications).includes("银行卡"));
	} finally {
		restore();
	}
});

test("已经交出响应之后才出的错：请求并没有放行，不弹通知，也不会再调用一次 $done", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("好的")));
	t.after(() => up.close());
	surge.reset();
	const original = globalThis.$done;
	let calls = 0;
	globalThis.$done = () => {
		calls++;
		throw new Error("done 坏了");
	};
	try {
		setInput({ body: ask(), argument: argString(relayArgs(up)) });
		await run();
	} finally {
		globalThis.$done = original;
	}
	assert.equal(calls, 1, "$done 只调用了一次");
	assert.deepEqual(surge.notifications, []);
});

test("通知发不出去（没有 $notification 或者它抛错）不影响放行", async () => {
	surge.reset();
	const original = globalThis.$notification;
	try {
		globalThis.$notification = undefined;
		assert.deepEqual((await trigger({ body: "不是 JSON", args: { Provider: "grok", GrokKey: "k" } })).out, {});
		globalThis.$notification = {
			post() {
				throw new Error("通知坏了");
			},
		};
		assert.deepEqual((await trigger({ body: "不是 JSON", args: { Provider: "grok", GrokKey: "k" } })).out, {});
	} finally {
		globalThis.$notification = original;
	}
});

test("提示词里的特殊字符（& = % +）能原样送到模型", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("ok")));
	t.after(() => up.close());
	surge.reset();
	const system = "回答不要超过100%，1+1=2 & 别的";
	await trigger({ args: relayArgs(up, { SystemPrompt: system }) });
	expectSystem(up.requests[0].body.messages[0].content, system);
});

test("策略、超时、最大长度参数被传给 Surge", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("ok")));
	t.after(() => up.close());
	surge.reset();
	await trigger({ args: relayArgs(up, { Policy: "代理组", Timeout: "90", MaxTokens: "512" }) });
	// 「最多等待」是共用的预算：发请求时已经用掉了几毫秒，向下取整后可能是 89，所以只要求在 88 到 90 之间
	const { policy, timeout } = surge.calls[0];
	assert.ok(timeout >= 88 && timeout <= 90, `等待时间应该来自参数里的 90 秒：${timeout}`);
	assert.deepEqual([policy, up.requests[0].body.max_tokens], ["代理组", 512]);
});

test("长回答被切成多个 delta，拼回去与原文一致", async t => {
	const long = `${"很长的一段话。".repeat(60)}\n\n第二段"带引号"`;
	const up = await startUpstream((_, res) => reply(res, openaiReply(long)));
	t.after(() => up.close());
	surge.reset();
	const { json, count } = await trigger({ args: relayArgs(up) });
	assert.equal(json.content, long);
	assert.ok(count > 5);
});

test("多轮：input 里的历史消息按顺序转给模型", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("ok")));
	t.after(() => up.close());
	surge.reset();
	const body = {
		input: [
			{ type: "message", message: { role: "user", content: [{ type: "text", text: "我叫小明" }] } },
			{ type: "message", message: { role: "assistant", content: [{ type: "text", text: "你好小明" }] } },
			{ type: "message", message: { role: "user", content: [{ type: "text", text: "我叫什么" }] } },
		],
	};
	await trigger({ body, args: relayArgs(up) });
	assert.deepEqual(
		up.requests[0].body.messages.map(m => m.role),
		["system", "user", "assistant", "user"],
	);
});

test("视频：模型按提示词说明做不了，脚本不会尝试别的（回答原样显示）", async t => {
	const answer = "我无法为你画出那个猫咪视频。可以按这个提示词交给视频工具：一只橘猫趴在窗边晒太阳。";
	const up = await startUpstream((_, res) => reply(res, openaiReply(answer)));
	t.after(() => up.close());
	surge.reset();
	const { json } = await trigger({ body: ask("嘿Siri让千问画那个猫咪的视频"), args: relayArgs(up) });
	assert.equal(json.content, answer);
	assert.match(up.requests[0].body.messages[0].content, /目前无法生成视频/);
});

// ---------- 画图 ----------

/** 对话和画图都走同一个假服务（用 relay 的地址和密钥） */
const drawArgs = (up, extra = {}) => relayArgs(up, { RelayModel: "chat-1", ImageProvider: "relay", ImageModel: "img-1", ...extra });
const PENGUIN = { prompt: "a cute baby penguin on ice", caption: "一只站在冰面上的小企鹅" };

test("画图：模型调用工具 → 请求画图接口 → 图片存本地 → Siri 收到图片事件，之后能把图取回来", async t => {
	const png = fakePng(800, 600, 4000);
	const up = await startFakeProvider({
		chat: () => ({ body: toolCall(PENGUIN) }),
		image: () => ({ body: { data: [{ b64_json: bytesToBase64(png) }] } }),
	});
	t.after(() => up.close());
	surge.reset();
	const { json, frames } = await trigger({ body: ask("嘿Siri让千问换一个小企鹅"), args: drawArgs(up) });

	// 对话请求：带了画图工具，系统提示要求调用它
	const chat = up.requests.find(r => r.url.endsWith("/chat/completions"));
	assert.equal(chat.body.tools[0].function.name, "generate_image");
	expectSystem(chat.body.messages[0].content, defaultSystemPrompt(true));
	// 画图请求：用模型给的英文描述
	const draw = up.requests.find(r => r.url.endsWith("/images/generations"));
	assert.deepEqual(draw.body, { model: "img-1", prompt: PENGUIN.prompt });
	assert.equal(draw.headers.authorization, "Bearer k-123");
	// 两次请求共用「最多等 60 秒」这一个额度：画图那次拿到的是剩下的时间
	const [chatCall, imageCall] = surge.calls;
	assert.ok(chatCall.timeout <= 60 && chatCall.timeout >= 55, `对话的超时 ${chatCall.timeout}`);
	assert.ok(imageCall.timeout <= chatCall.timeout && imageCall.timeout >= 5, `画图的超时 ${imageCall.timeout}`);

	// Siri 响应：画图事件序列，图片地址在千问图片主机名下，尺寸来自真实图片，文字说明是模型写的 caption
	assert.ok(frames.some(f => f.event.endsWith("image_generator_call.completed")));
	const url = imageUrlOf(frames);
	assert.match(url, new RegExp(`^https://${IMAGE_HOST.replaceAll(".", "\\.")}${IMAGE_PATH}[0-9a-f]{32}\\.png$`));
	const image = frames.find(f => f.event.endsWith("message.content[].added")).data["session.response.choices[].items[].message.content[].added"].content.image_generator_image;
	assert.deepEqual([image.width, image.height, image.prompt], [800, 600, PENGUIN.prompt]);
	assert.deepEqual(json, { content: PENGUIN.caption, suggestions: ["", "", ""], summary: "换一个小企鹅" });
	assert.equal(frames.at(-1).data["session.response.done"].model, "zaodian");

	// 状态：记为绘图成功
	assert.deepEqual([state().last.ok, state().last.kind, state().ok], [true, "image", 1]);

	// 之后 Siri 来取图：图片脚本直接返回存好的字节
	surge.done.length = 0;
	setInput({ url, argument: argString({ LogLevel: "WARN" }) });
	serveImage();
	const served = surge.done[0].response;
	assert.equal(served.status, 200);
	assert.equal(served.headers["Content-Type"], "image/png");
	assert.deepEqual([...served.body], [...png]);
	assert.equal(surge.blocked.length, 0);
});

/** 内置 Gemini 画图：对话走假中转，画图的 Google 地址改到同一个假服务 */
const geminiDrawArgs = up => relayArgs(up, { RelayModel: "chat-1", ImageProvider: "gemini", GeminiKey: "AIza-g" });
const toGoogle = up => {
	surge.route = url => url.replace("https://generativelanguage.googleapis.com", up.url);
	return () => {
		surge.route = url => url;
		return up.close();
	};
};

test("画图：Gemini 走原生 :generateContent（不再发 /images/generations，那会被转成已下线的 Imagen :predict），Siri 照样收到本地图片", async t => {
	const jpeg = fakeJpeg(1024, 1024);
	const up = await startFakeProvider({
		chat: () => ({ body: toolCall(PENGUIN) }),
		other: () => ({ body: { candidates: [{ content: { role: "model", parts: [{ inlineData: { mimeType: "image/jpeg", data: bytesToBase64(jpeg) } }] }, finishReason: "STOP" }] } }),
	});
	t.after(toGoogle(up));
	surge.reset();
	const { json, frames } = await trigger({ body: ask("嘿Siri让千问画一只小企鹅"), args: geminiDrawArgs(up) });

	const draw = up.requests.filter(r => !r.url.endsWith("/chat/completions"));
	assert.equal(draw.length, 1);
	assert.deepEqual([draw[0].method, draw[0].url], ["POST", "/v1beta/models/gemini-nano-banana-3:generateContent"]);
	assert.equal(draw[0].headers["x-goog-api-key"], "AIza-g");
	assert.equal(draw[0].headers.authorization, undefined);
	assert.deepEqual(draw[0].body, { contents: [{ role: "user", parts: [{ text: PENGUIN.prompt }] }], generationConfig: { responseModalities: ["IMAGE"] } });

	assert.match(imageUrlOf(frames), new RegExp(`^https://${IMAGE_HOST.replaceAll(".", "\\.")}${IMAGE_PATH}[0-9a-f]{32}\\.jpg$`));
	assert.equal(json.content, PENGUIN.caption);
	assert.deepEqual([state().last.ok, state().last.kind, state().ok], [true, "image", 1]);
});

test("画图失败：Gemini 只回了文字（没出图）时，原因里带着模型说的话", async t => {
	const up = await startFakeProvider({
		chat: () => ({ body: toolCall(PENGUIN) }),
		other: () => ({ body: { candidates: [{ content: { role: "model", parts: [{ text: "这个内容我不能画" }] }, finishReason: "STOP" }] } }),
	});
	t.after(toGoogle(up));
	surge.reset();
	const { json } = await trigger({ args: geminiDrawArgs(up) });
	assert.equal(json.content, "画图失败\n绘图：Gemini · gemini-nano-banana-3\n原因：上游只回了文字，没有出图：这个内容我不能画");
	assert.deepEqual([state().last.ok, state().last.kind, state().fail], [false, "image", 1]);
});

test("画图：上游给的是图片网址时，会下载下来再存本地（Siri 拿到的仍是本地地址）", async t => {
	const png = fakePng(1024, 1024, 100);
	const holder = {};
	const up = await startFakeProvider({
		chat: () => ({ body: toolCall(PENGUIN) }),
		image: () => ({ body: { data: [{ url: `${holder.url}/files/p.png` }] } }),
		file: () => ({ bytes: png }),
	});
	holder.url = up.url;
	t.after(() => up.close());
	surge.reset();
	const { frames } = await trigger({ body: ask("画一只小企鹅"), args: drawArgs(up) });
	const url = imageUrlOf(frames);
	assert.ok(url.startsWith(`https://${IMAGE_HOST}${IMAGE_PATH}`));
	assert.ok(!url.includes("127.0.0.1"));
	assert.equal(surge.calls.filter(call => call["binary-mode"]).length, 1);
});

test("画图开着时，普通问题还是普通回答（对话请求里带着工具，但模型没有调用）", async t => {
	const up = await startFakeProvider({ chat: () => ({ body: openaiReply("你好呀") }) });
	t.after(() => up.close());
	surge.reset();
	const { json, frames } = await trigger({ args: drawArgs(up) });
	assert.equal(json.content, "你好呀");
	assert.ok(!frames.some(f => f.event.includes("image_generator")));
	assert.equal(up.requests.length, 1);
	assert.equal(state().last.kind, "text");
});

test("画图：模型或中转不支持工具时，去掉工具重试一次，仍然得到普通回答", async t => {
	const up = await startFakeProvider({
		chat: req => (req.body.tools ? { status: 400, body: { error: { message: "Unsupported parameter: tools" } } } : { body: openaiReply("我只能聊天") }),
	});
	t.after(() => up.close());
	surge.reset();
	const { json } = await trigger({ args: drawArgs(up) });
	assert.equal(json.content, "我只能聊天");
	assert.equal(up.requests.length, 2);
	assert.ok("tools" in up.requests[0].body);
	assert.ok(!("tools" in up.requests[1].body));
	assert.equal(state().ok, 1);
});

test("画图失败：画图接口报错，Siri 里分行显示原因，记为绘图失败", async t => {
	const up = await startFakeProvider({
		chat: () => ({ body: toolCall(PENGUIN) }),
		image: () => ({ status: 403, body: { error: { message: "Your organization must be verified" } } }),
	});
	t.after(() => up.close());
	surge.reset();
	const { json, frames } = await trigger({ args: drawArgs(up) });
	assert.equal(json.content, "画图失败\n绘图：中转 · img-1\n原因：上游返回 403：Your organization must be verified");
	assert.ok(!frames.some(f => f.event.includes("image_generator")), "失败时按普通文字回答");
	assert.deepEqual([state().last.ok, state().last.kind, state().fail], [false, "image", 1]);
});

test("画图失败：图片太大放不进 Surge 的本地存储", async t => {
	const up = await startFakeProvider({
		chat: () => ({ body: toolCall(PENGUIN) }),
		image: () => ({ body: { data: [{ b64_json: bytesToBase64(fakePng(4096, 4096, MAX_IMAGE_BYTES)) }] } }),
	});
	t.after(() => up.close());
	surge.reset();
	const { json } = await trigger({ args: drawArgs(up) });
	assert.match(json.content, /^画图失败\n绘图：中转 · img-1\n原因：图片太大（9\.1 MB）/);
	assert.deepEqual(
		[...surge.store.keys()].filter(key => key.startsWith("SiriLLMImage_")),
		[],
	);
});

test("画图没配好（缺密钥）：对话照常，不带工具，系统提示说明不能画图", async t => {
	const up = await startFakeProvider({ chat: () => ({ body: openaiReply("我不能直接画图，给你一段提示词：…") }) });
	t.after(() => up.close());
	surge.reset();
	surge.route = url => url.replace("https://api.openai.com", up.url);
	const { json } = await trigger({ args: relayArgs(up, { ImageProvider: "openai" }) });
	assert.match(json.content, /不能直接画图/);
	assert.ok(!("tools" in up.requests[0].body));
	expectSystem(up.requests[0].body.messages[0].content, defaultSystemPrompt(false));
});

test("画图：模型调用了工具但没给描述时，用用户说的话当描述；没有说明文字时用描述当说明", async t => {
	const up = await startFakeProvider({
		chat: () => ({ body: toolCall({}) }),
		image: () => ({ body: { data: [{ b64_json: bytesToBase64(fakePng(64, 64)) }] } }),
	});
	t.after(() => up.close());
	surge.reset();
	const { json } = await trigger({ body: ask("嘿Siri让千问换一个小企鹅"), args: drawArgs(up) });
	assert.equal(up.requests.find(r => r.url.endsWith("/images/generations")).body.prompt, "换一个小企鹅");
	assert.equal(json.content, "换一个小企鹅");
});

test("唤起说法（嘿 Siri、问千问）不会发给模型，系统提示里也说明了这是唤起方式", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("我是 Mercury")));
	t.after(() => up.close());
	surge.reset();
	const { json } = await trigger({ body: ask("嘿Siri帮我问千问你是谁"), args: relayArgs(up) });
	assert.equal(json.content, "我是 Mercury");
	assert.equal(json.summary, "你是谁");
	assert.deepEqual(up.requests[0].body.messages[1], { role: "user", content: "你是谁" });
	assert.match(up.requests[0].body.messages[0].content, /这只是唤起方式/);
});

// ---------- 写作工具里的「撰写」 ----------

const writeAsk = (text, extra) => composeBody([{ type: "text", text }], extra);
/** 按约定格式写的回答：正文、单独一行的 @@@、三条建议 */
const COMPOSED = "尊敬的老板：\n我想请假一天，谢谢。\n@@@\n改成更简短的版本\n换成更正式的语气\n改成要点列表";
const COMPOSED_BODY = "尊敬的老板：\n我想请假一天，谢谢。";

test("创作请求：按写作工具要的格式返回（body + 三条 refinements）；模型拿到创作提示词 + 输出格式要求 + 当前时间", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply(COMPOSED)));
	t.after(() => up.close());
	surge.reset();
	const { json, frames } = await trigger({ args: relayArgs(up), body: writeAsk("写一封给老板的请假邮件") });
	assert.deepEqual(json, { body: COMPOSED_BODY, refinements: ["改成更简短的版本", "换成更正式的语气", "改成要点列表"] });
	assert.deepEqual(Object.keys(json), ["body", "refinements"]);
	assert.equal(frames.at(-1).event, "session.response.done");

	const [req] = up.requests;
	expectSystem(req.body.messages[0].content, composeSystem(DEFAULT_COMPOSE_PROMPT));
	assert.deepEqual(req.body.messages[1], { role: "user", content: "写一封给老板的请假邮件" });
	assert.ok(!("tools" in req.body), "创作不带任何工具");

	const saved = state();
	assert.deepEqual([saved.ok, saved.last.feature, saved.last.kind, saved.last.chars], [1, "compose", "text", COMPOSED_BODY.length]);
});

test("创作请求：用户打字输入的要求一个字都不改；同样的话在 Siri 对话里仍然会去掉唤起说法", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply(COMPOSED)));
	t.after(() => up.close());
	surge.reset();
	const spoken = "嘿Siri 帮我问千问写个请假条";
	await trigger({ args: relayArgs(up), body: writeAsk(spoken) });
	assert.equal(up.requests[0].body.messages[1].content, spoken);
	await trigger({ args: relayArgs(up), body: ask(spoken) });
	assert.equal(up.requests[1].body.messages[1].content, "写个请假条");
});

test("创作请求：模型没按格式写（没有 @@@ 分隔行）时，整段是正文，建议用默认的；建议不够三条时补齐", async t => {
	let text = "只有正文，没有分隔行。";
	const up = await startUpstream((_, res) => reply(res, openaiReply(text)));
	t.after(() => up.close());
	surge.reset();
	assert.deepEqual((await trigger({ args: relayArgs(up), body: writeAsk("写点什么") })).json, { body: "只有正文，没有分隔行。", refinements: DEFAULT_REFINEMENTS });
	text = "正文\n@@@\n只给了一条建议";
	assert.deepEqual((await trigger({ args: relayArgs(up), body: writeAsk("写点什么") })).json, { body: "正文", refinements: ["只给了一条建议", "改成更简短的版本", "换成更正式的语气"] });
});

test("创作请求：自定义的创作提示词换掉内置的，输出格式的要求仍然附在后面；对话用的 SystemPrompt 不影响创作", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply(COMPOSED)));
	t.after(() => up.close());
	surge.reset();
	const args = relayArgs(up, { ComposePrompt: "你是一位写文言文的先生。", SystemPrompt: "对话用的提示词" });
	await trigger({ args, body: writeAsk("写一封信") });
	expectSystem(up.requests[0].body.messages[0].content, composeSystem("你是一位写文言文的先生。"));
	assert.ok(!up.requests[0].body.messages[0].content.includes("对话用的提示词"));
	assert.ok(up.requests[0].body.messages[0].content.includes("另起一行只写 @@@"));

	await trigger({ args, body: ask("你好") });
	expectSystem(up.requests[1].body.messages[0].content, "对话用的提示词");
});

test("创作请求不画图：配了画图服务商也不带 generate_image 工具，模型回答直接当正文", async t => {
	const up = await startFakeProvider({ chat: () => ({ body: openaiReply(COMPOSED) }) });
	t.after(() => up.close());
	surge.reset();
	const args = relayArgs(up, { ImageProvider: "relay", ImageModel: "img" });
	assert.equal((await trigger({ args, body: writeAsk("画一只猫") })).json.body, COMPOSED_BODY);
	assert.ok(!("tools" in up.requests[0].body));
	await trigger({ args, body: ask("你好") });
	assert.equal(up.requests[1].body.tools[0].function.name, "generate_image", "对话照样带画图工具");
});

test("创作请求出错（上游报错 / 没配好 / 模型没写内容）：错误说明放在 body 里，refinements 是三个空字符串，状态记为失败并标明是创作", async t => {
	const up = await startUpstream((req, res) => (req.body.messages.at(-1).content === "出错" ? reply(res, { error: { message: "密钥无效" } }, 401) : reply(res, openaiReply("@@@\n甲\n乙\n丙"))));
	t.after(() => up.close());
	surge.reset();
	const failed = await trigger({ args: relayArgs(up), body: writeAsk("出错") });
	assert.deepEqual(failed.json, { body: "请求失败\n服务商：中转 · m-1\n原因：上游返回 401：密钥无效", refinements: BLANK_REFINEMENTS });

	const empty = await trigger({ args: relayArgs(up), body: writeAsk("写点什么") });
	assert.deepEqual(empty.json, { body: "请求失败\n服务商：中转 · m-1\n原因：模型没有返回内容。", refinements: BLANK_REFINEMENTS }, "模型只写了分隔行和建议，没有正文");

	const unset = await trigger({ args: { Provider: "grok" }, body: writeAsk("写点什么") });
	assert.deepEqual(unset.json, { body: "还没配置好\n原因：Grok 的密钥（GrokKey）没填。\n处理：请在 Surge 的模块参数里补上。", refinements: BLANK_REFINEMENTS });

	assert.deepEqual([state().ok ?? 0, state().fail, state().last.feature, state().last.ok], [0, 3, "compose", false]);
});

test("创作请求的追问：之前的回答是我们返回过的 JSON 时，还原成正文再发给模型，模型看到的是自然的对话", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("改短的版本\n@@@\n甲\n乙\n丙")));
	t.after(() => up.close());
	surge.reset();
	const first = JSON.stringify({ body: COMPOSED_BODY, refinements: ["改成更简短的版本", "换成更正式的语气", "改成要点列表"] });
	const body = writeAsk("写一封给老板的请假邮件", {
		input: [
			{ type: "message", message: { role: "user", content: [{ type: "text", text: "写一封给老板的请假邮件" }] } },
			{ type: "message", message: { role: "assistant", content: [{ type: "text", text: first }] } },
			{ type: "message", message: { role: "user", content: [{ type: "text", text: "改成更简短的版本" }] } },
		],
	});
	const { json } = await trigger({ args: relayArgs(up), body });
	assert.equal(json.body, "改短的版本");
	assert.deepEqual(
		up.requests[0].body.messages.slice(1),
		[
			{ role: "user", content: "写一封给老板的请假邮件" },
			{ role: "assistant", content: COMPOSED_BODY },
			{ role: "user", content: "改成更简短的版本" },
		],
	);
});

test("创作请求：请求里要求的正文键不是 body 时，返回的 JSON 跟着用那个键", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply(COMPOSED)));
	t.after(() => up.close());
	surge.reset();
	const body = writeAsk("写点什么");
	body.response_format.json_schema.content_property = "article";
	const { json } = await trigger({ args: relayArgs(up), body });
	assert.deepEqual(Object.keys(json), ["article", "refinements"]);
	assert.equal(json.article, COMPOSED_BODY);
});

test("创作请求：不支持识图的模型，图片换成一句文字说明，模型不会瞎编", async t => {
	const up = await startFakeProvider({ chat: () => ({ body: openaiReply(COMPOSED) }) });
	t.after(async () => {
		surge.route = url => url;
		await up.close();
	});
	surge.reset();
	surge.route = url => url.replace("https://api.deepseek.com", up.url);
	const body = composeBody([IMG, { type: "text", text: "根据这张图写一段文案" }]);
	await trigger({ args: { Provider: "deepseek", DeepSeekKey: "sk-ds-1234567890", DeepSeekModel: "deepseek-v4-pro" }, body });
	const sent = up.requests[0].body.messages[1].content;
	assert.ok(sent.includes(IMAGE_NOTICE) && sent.includes("根据这张图写一段文案"), sent);
});

test("日志里标明是创作；Surge 面板的「最近」也写上「创作」", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply(COMPOSED)));
	t.after(() => up.close());
	surge.reset();
	const original = console.log;
	const logs = [];
	console.log = (...args) => logs.push(args.join(" "));
	try {
		await trigger({ args: relayArgs(up, { LogLevel: "INFO" }), body: writeAsk("写一封信") });
	} finally {
		console.log = original;
	}
	assert.ok(
		logs.some(line => /\[INFO\]\n创作 中转 m-1 成功 · \d+ 毫秒 · \d+ 字/.test(line)),
		logs.join("|"),
	);
});

// ---------- 接管项：按 User-Agent 认出是哪一类功能，每一项都能单独关掉 ----------

const REQUESTS = { chat: () => ask("你好"), compose: () => writeAsk("写点什么"), vision: () => visionBody([IMG]) };
const SWITCH = { chat: "EnableChat", compose: "EnableCompose", vision: "EnableVision" };

test("接管项的开关：关掉的那一类原样放行（不调用模型、不弹通知），记一次放行；其余两类照常处理", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply(COMPOSED)));
	t.after(() => up.close());
	for (const feature of ["chat", "compose", "vision"]) {
		surge.reset();
		const args = relayArgs(up, { [SWITCH[feature]]: "0" });
		const off = await trigger({ args, headers: { "user-agent": AGENTS[feature] }, body: REQUESTS[feature]() });
		assert.deepEqual(off.out, {}, `${feature} 关掉后原样放行`);
		const calls = surge.calls.length;
		assert.equal(calls, 0, "不调用模型");
		assert.deepEqual(surge.notifications, [], "自己关掉的，不弹通知");
		assert.deepEqual([state().passed, state().ok ?? 0, state().fail ?? 0], [1, 0, 0], "放行不算成功也不算失败");
		assert.deepEqual(
			state().history.map(entry => [entry.pass, entry.feature]),
			[[true, feature]],
		);

		for (const other of ["chat", "compose", "vision"].filter(item => item !== feature)) {
			const on = await trigger({ args, headers: { "user-agent": AGENTS[other] }, body: REQUESTS[other]() });
			assert.ok(on.out.response, `${other} 不受 ${feature} 的开关影响`);
		}
	}
});

test("接管项的开关：只有明确填 0 才关；没填、填空、填 1 都是打开", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("好的")));
	t.after(() => up.close());
	surge.reset();
	for (const value of [undefined, "", "1", "乱写"]) {
		const extra = value === undefined ? {} : { EnableChat: value };
		const { out } = await trigger({ args: relayArgs(up, extra), headers: { "user-agent": AGENTS.chat } });
		assert.ok(out.response, String(value));
	}
	assert.equal(state().passed, undefined);
});

test("接管项靠 User-Agent 认：认得出时请求体长什么样都不影响；认不出时才看 group id", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("好的")));
	t.after(() => up.close());
	surge.reset();
	// User-Agent 是写作工具，请求体却是 Siri 对话的样子：按写作工具算（请求头的名字大小写随意）
	assert.deepEqual((await trigger({ args: relayArgs(up, { EnableCompose: "0" }), headers: { "User-Agent": AGENTS.compose }, body: ask("你好") })).out, {});
	// 没有 User-Agent：看请求体里的 group id
	assert.deepEqual((await trigger({ args: relayArgs(up, { EnableCompose: "0" }), body: writeAsk("写点什么") })).out, {});
	assert.deepEqual((await trigger({ args: relayArgs(up, { EnableVision: "0" }), body: visionBody([IMG]) })).out, {});
	assert.equal(up.requests.length, 0);
	assert.equal(state().passed, 3);
	// 什么都认不出的请求，仍按 Siri 对话处理（受 Siri 对话的开关管）
	assert.deepEqual((await trigger({ args: relayArgs(up, { EnableChat: "0" }), headers: { "user-agent": "curl/8.0" } })).out, {});
});

// ---------- 视觉智能 ----------

test("视觉智能：用识图提示词把照片发给模型（不带任何工具），回答按 Siri 的格式返回，标题取第一句，结束时 model 是识图模型", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("这是一包**利群**香烟。\n\n焦油量 11mg。")));
	t.after(() => up.close());
	surge.reset();
	const args = relayArgs(up, { ImageProvider: "relay", ImageModel: "img" });
	const { json, frames } = await trigger({ args, headers: { "user-agent": AGENTS.vision }, body: visionBody([IMG]) });
	assert.deepEqual(json, { content: "这是一包**利群**香烟。\n\n焦油量 11mg。", suggestions: ["", "", ""], summary: "这是一包利群香烟" });
	assert.equal(frames.at(-1).data["session.response.done"].model, SIRI_VISION_MODEL_ID);
	assert.equal(frames.find(f => f.event === "session.response.created").data["session.response.created"].model, "qwenapp-apple-tqa");

	const [req] = up.requests;
	expectSystem(req.body.messages[0].content, DEFAULT_VISION_PROMPT);
	assert.deepEqual(req.body.messages[1].content, [{ type: "image_url", image_url: { url: IMG.image_url.url } }], "照片原样交给模型，没有任何文字");
	assert.ok(!("tools" in req.body), "识图不带画图工具，即使配了画图");
	assert.deepEqual([state().last.feature, state().last.kind, state().ok], ["vision", "text", 1]);
});

test("视觉智能：自定义的 VisionPrompt 换掉内置的；对话的 SystemPrompt 和创作提示词都不影响它", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("一只猫。")));
	t.after(() => up.close());
	surge.reset();
	const args = relayArgs(up, { VisionPrompt: "你是动物专家，只回答动物。", SystemPrompt: "对话提示词", ComposePrompt: "创作提示词" });
	await trigger({ args, headers: { "user-agent": AGENTS.vision }, body: visionBody([IMG]) });
	expectSystem(up.requests[0].body.messages[0].content, "你是动物专家，只回答动物。");
});

test("视觉智能：照片后面带文字（追问）时，文字也一起交给模型", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("是柴犬。")));
	t.after(() => up.close());
	surge.reset();
	await trigger({ args: relayArgs(up), headers: { "user-agent": AGENTS.vision }, body: visionBody([IMG, { type: "text", text: "这是什么狗" }]) });
	assert.deepEqual(up.requests[0].body.messages[1].content, [
		{ type: "image_url", image_url: { url: IMG.image_url.url } },
		{ type: "text", text: "这是什么狗" },
	]);
});

test("视觉智能：当前模型不能识图（DeepSeek 的 deepseek-v4-pro）时直接说明原因和出路，不去问模型，记为失败", async () => {
	surge.reset();
	const { json, frames } = await trigger({ args: { Provider: "deepseek", DeepSeekKey: "sk-ds-1234567890", DeepSeekModel: "deepseek-v4-pro" }, headers: { "user-agent": AGENTS.vision }, body: visionBody([IMG]) });
	assert.equal(json.content, noVisionText({ label: "DeepSeek", model: "deepseek-v4-pro" }));
	assert.match(json.content, /^当前的模型不能识图\n服务商：DeepSeek · deepseek-v4-pro\n/);
	assert.equal(frames.at(-1).data["session.response.done"].model, SIRI_VISION_MODEL_ID);
	assert.equal(surge.calls.length, 0, "没有请求任何服务");
	assert.deepEqual([state().ok ?? 0, state().fail, state().last.feature, state().last.error], [0, 1, "vision", "当前模型不支持识图"]);
});

test("视觉智能：上游报错、模型没写内容，也显示成回答，状态里记为失败", async t => {
	const up = await startUpstream((req, res) => (req.body.messages[1].content.length === 1 ? reply(res, { error: { message: "密钥无效" } }, 401) : reply(res, openaiReply("   "))));
	t.after(() => up.close());
	surge.reset();
	const failed = await trigger({ args: relayArgs(up), headers: { "user-agent": AGENTS.vision }, body: visionBody([IMG]) });
	assert.equal(failed.json.content, "请求失败\n服务商：中转 · m-1\n原因：上游返回 401：密钥无效");
	const empty = await trigger({ args: relayArgs(up), headers: { "user-agent": AGENTS.vision }, body: visionBody([IMG, { type: "text", text: "这是什么" }]) });
	assert.equal(empty.json.content, "请求失败\n服务商：中转 · m-1\n原因：模型没有返回内容。");
	assert.deepEqual([state().fail, state().last.feature], [2, "vision"]);
});

test("日志里按功能标明：对话、创作、视觉；Surge 面板的「最近」除对话外也标出来", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply(COMPOSED)));
	t.after(() => up.close());
	surge.reset();
	const original = console.log;
	const logs = [];
	console.log = (...args) => logs.push(args.join(" "));
	try {
		const args = relayArgs(up, { LogLevel: "INFO" });
		await trigger({ args, headers: { "user-agent": AGENTS.chat } });
		await trigger({ args, headers: { "user-agent": AGENTS.compose }, body: writeAsk("写点什么") });
		await trigger({ args, headers: { "user-agent": AGENTS.vision }, body: visionBody([IMG]) });
		await trigger({ args: relayArgs(up, { LogLevel: "INFO", EnableCompose: "0" }), headers: { "user-agent": AGENTS.compose }, body: writeAsk("写点什么") });
	} finally {
		console.log = original;
	}
	const text = logs.join("|");
	for (const label of ["对话 中转 m-1 成功", "创作 中转 m-1 成功", "视觉 中转 m-1 成功", "写作工具已在设置里关闭，原样放行"]) assert.ok(text.includes(label), `${label}：${text}`);
});

// ---------- 追问：发往 /v1/sessions/<会话号>/responses，请求里只有新的一句话，前文靠模块自己记 ----------

const FOLLOW_UP = id => `https://${SIRI_HOST}/v1/sessions/${id}/responses`;
/** 追问的请求体：和真实抓包同构，input 里只有新的一句话，再加上 previous_choice_id */
const followUp = (text, choice = "choice_x") => ({ ...ask(text), previous_choice_id: choice });
const created = frames => frames.find(f => f.event === "session.created")?.data["session.created"].id;
const choiceOf = frames => frames.find(f => f.event === "session.response.choices[].added").data["session.response.choices[].added"].choice.id;
/** 发给模型的对话（去掉第一条系统提示词） */
const talkOf = request => request.body.messages.slice(1);
const said = (role, content) => ({ role, content });
const countedReplies = up => (_, res) => reply(res, openaiReply(`第${up().requests.length}次回答`));

test("追问：用会话号取回前文接着聊；追问的响应沿用会话号、不再发 session.created，choice 编号是新的", async t => {
	const up = await startUpstream(countedReplies(() => up));
	t.after(() => up.close());
	surge.reset();
	const first = await trigger({ args: relayArgs(up) });
	const session = created(first.frames);
	assert.match(session, /^sess_/);
	assert.equal(first.json.content, "第1次回答");

	const second = await trigger({ args: relayArgs(up), url: FOLLOW_UP(session), body: followUp("你是什么模型", choiceOf(first.frames)) });
	assert.equal(second.json.content, "第2次回答");
	assert.deepEqual(talkOf(up.requests[1]), [said("user", "你好"), said("assistant", "第1次回答"), said("user", "你是什么模型")]);
	assert.equal(second.frames[0].event, "session.response.created");
	assert.equal(created(second.frames), undefined, "追问不再发 session.created");
	assert.equal(second.frames[0].data["session.response.created"].session_id, session);
	assert.equal(second.frames.at(-1).data["session.response.done"].session_id, session);
	assert.notEqual(choiceOf(second.frames), choiceOf(first.frames));
	assert.equal(second.json.summary, "你是什么模型");

	const third = await trigger({ args: relayArgs(up), url: FOLLOW_UP(session), body: followUp("再说一遍", choiceOf(second.frames)) });
	assert.equal(third.json.content, "第3次回答");
	assert.deepEqual(talkOf(up.requests[2]), [said("user", "你好"), said("assistant", "第1次回答"), said("user", "你是什么模型"), said("assistant", "第2次回答"), said("user", "再说一遍")]);
	assert.deepEqual([state().ok, state().fail], [3, 0]);
});

test("追问：两段对话互不串；会话号没见过（过期或没存下来）时只按这一句回答，照样沿用会话号，之后能接着聊", async t => {
	const up = await startUpstream(countedReplies(() => up));
	t.after(() => up.close());
	surge.reset();
	const a = created((await trigger({ args: relayArgs(up), body: ask("甲的问题") })).frames);
	const b = created((await trigger({ args: relayArgs(up), body: ask("乙的问题") })).frames);
	assert.notEqual(a, b);
	await trigger({ args: relayArgs(up), url: FOLLOW_UP(a), body: followUp("甲的追问") });
	assert.deepEqual(talkOf(up.requests[2]), [said("user", "甲的问题"), said("assistant", "第1次回答"), said("user", "甲的追问")]);

	const lost = await trigger({ args: relayArgs(up), url: FOLLOW_UP("sess_never-seen"), body: followUp("你还记得吗") });
	assert.deepEqual(talkOf(up.requests[3]), [said("user", "你还记得吗")]);
	assert.equal(lost.frames[0].event, "session.response.created");
	assert.equal(lost.frames[0].data["session.response.created"].session_id, "sess_never-seen");
	assert.equal(lost.json.content, "第4次回答");

	await trigger({ args: relayArgs(up), url: FOLLOW_UP("sess_never-seen"), body: followUp("那现在呢") });
	assert.deepEqual(talkOf(up.requests[4]), [said("user", "你还记得吗"), said("assistant", "第4次回答"), said("user", "那现在呢")]);
});

test("追问失败的那一轮不进前文：下一次追问接在上一次成功的回答后面", async t => {
	let broken = false;
	const up = await startUpstream((_, res) => (broken ? reply(res, { error: { message: "Incorrect API key" } }, 401) : reply(res, openaiReply("好的"))));
	t.after(() => up.close());
	surge.reset();
	const first = await trigger({ args: relayArgs(up) });
	const session = created(first.frames);
	broken = true;
	const bad = await trigger({ args: relayArgs(up), url: FOLLOW_UP(session), body: followUp("第二问", choiceOf(first.frames)) });
	assert.match(bad.json.content, /^请求失败/);
	assert.equal(bad.frames[0].data["session.response.created"].session_id, session, "失败的回答也在这个会话里");
	broken = false;
	await trigger({ args: relayArgs(up), url: FOLLOW_UP(session), body: followUp("第三问", choiceOf(bad.frames)) });
	assert.deepEqual(talkOf(up.requests.at(-1)), [said("user", "你好"), said("assistant", "好的"), said("user", "第三问")]);
});

test("追问：之前发过的照片跟着带上，模型接着看图回答；照片存在本地", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("一只猫")));
	t.after(() => up.close());
	surge.reset();
	const first = await trigger({ args: relayArgs(up), body: siriBody([IMG, { type: "text", text: "这是什么" }]) });
	await trigger({ args: relayArgs(up), url: FOLLOW_UP(created(first.frames)), body: followUp("它几岁了") });
	assert.deepEqual(talkOf(up.requests[1]), [said("user", [IMG, { type: "text", text: "这是什么" }]), said("assistant", "一只猫"), said("user", "它几岁了")]);
	assert.ok(surge.store.get("SiriLLMSessions").includes("QUJDRA=="));
});

test("视觉智能的追问：请求里只有新的一句话（抓包如此），照片从存下的前文里带上，识图提示词照用", async t => {
	const up = await startUpstream(countedReplies(() => up));
	t.after(() => up.close());
	surge.reset();
	const headers = { "user-agent": AGENTS.vision };
	const first = await trigger({ args: relayArgs(up), headers, body: visionBody([IMG]) });
	const next = await trigger({ args: relayArgs(up), headers, url: FOLLOW_UP(created(first.frames)), body: visionBody([{ type: "text", text: "这是什么模型" }], { previous_choice_id: choiceOf(first.frames) }) });
	assert.equal(next.json.content, "第2次回答");
	assert.equal(next.frames.at(-1).data["session.response.done"].model, SIRI_VISION_MODEL_ID);
	const second = up.requests[1];
	expectSystem(second.body.messages[0].content, DEFAULT_VISION_PROMPT);
	assert.deepEqual(talkOf(second), [said("user", [IMG]), said("assistant", "第1次回答"), said("user", "这是什么模型")]);

	const third = await trigger({ args: relayArgs(up), headers, url: FOLLOW_UP(created(first.frames)), body: visionBody([{ type: "text", text: "产地呢" }], { previous_choice_id: choiceOf(next.frames) }) });
	assert.equal(third.json.content, "第3次回答");
	assert.deepEqual(talkOf(up.requests[2]), [said("user", [IMG]), said("assistant", "第1次回答"), said("user", "这是什么模型"), said("assistant", "第2次回答"), said("user", "产地呢")], "第二次追问照片还在");
});

test("追问的日志写明带上了几条前文、几张照片：照片没带上时一眼看得出", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("好的")));
	t.after(() => up.close());
	surge.reset();
	const original = console.log;
	const logs = [];
	console.log = (...args) => logs.push(args.join(" "));
	try {
		const args = relayArgs(up, { LogLevel: "INFO" });
		const headers = { "user-agent": AGENTS.vision };
		const photo = await trigger({ args, headers, body: visionBody([IMG]) });
		await trigger({ args, headers, url: FOLLOW_UP(created(photo.frames)), body: visionBody([{ type: "text", text: "这是什么" }]) });
		const text = await trigger({ args });
		await trigger({ args, url: FOLLOW_UP(created(text.frames)), body: followUp("再问") });
	} finally {
		console.log = original;
	}
	const lines = logs.filter(line => line.includes("追问："));
	assert.deepEqual(
		lines.map(line => line.slice(line.indexOf("追问："))),
		["追问：带上前文 2 条，照片 1 张", "追问：带上前文 2 条，照片 0 张"],
	);
});

test("追问：模型看不见照片（deepseek-v4-pro）时不存照片，追问里只有一句说明", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("看不到图片")));
	t.after(() => up.close());
	surge.reset();
	surge.route = url => url.replace("https://api.deepseek.com", up.url);
	const args = { Provider: "deepseek", DeepSeekKey: "sk-d", DeepSeekModel: "deepseek-v4-pro" };
	const first = await trigger({ args, body: siriBody([IMG, { type: "text", text: "这是什么" }]) });
	await trigger({ args, url: FOLLOW_UP(created(first.frames)), body: followUp("它几岁了") });
	assert.deepEqual(talkOf(up.requests[1]), [said("user", `${IMAGE_GONE}\n这是什么`), said("assistant", "看不到图片"), said("user", "它几岁了")]);
	assert.ok(!surge.store.get("SiriLLMSessions").includes("QUJDRA"), "存了也用不上的照片不留在本地");
});

test("追问：请求里自己带着之前的回答时，那就是完整的对话，不再重复接前文", async t => {
	const up = await startUpstream(countedReplies(() => up));
	t.after(() => up.close());
	surge.reset();
	const first = await trigger({ args: relayArgs(up) });
	const turn = (role, text) => ({ type: "message", message: { role, content: [{ type: "text", text }] } });
	const full = { input: [turn("user", "你好"), turn("assistant", "旧回答"), turn("user", "第二问")], previous_choice_id: "choice_x" };
	await trigger({ args: relayArgs(up), url: FOLLOW_UP(created(first.frames)), body: full });
	assert.deepEqual(talkOf(up.requests[1]), [said("user", "你好"), said("assistant", "旧回答"), said("user", "第二问")]);
});

test("追问：这一类功能在设置里关掉时原样放行，不调用模型，已存的对话不受影响", async t => {
	const up = await startUpstream(countedReplies(() => up));
	t.after(() => up.close());
	surge.reset();
	const first = await trigger({ args: relayArgs(up) });
	const session = created(first.frames);
	const off = await trigger({ args: relayArgs(up, { EnableChat: "0" }), url: FOLLOW_UP(session), body: followUp("关掉之后的追问") });
	assert.deepEqual(off.out, {});
	assert.equal(up.requests.length, 1);
	await trigger({ args: relayArgs(up), url: FOLLOW_UP(session), body: followUp("重新打开") });
	assert.deepEqual(talkOf(up.requests[1]), [said("user", "你好"), said("assistant", "第1次回答"), said("user", "重新打开")]);
});

test("追问：存储写不进去时照样回答（只是下一次追问没有前文），不当成脚本出错放行", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("好的")));
	t.after(() => up.close());
	surge.reset();
	const { write } = globalThis.$persistentStore;
	globalThis.$persistentStore.write = (data, key) => (key === "SiriLLMSessions" ? false : write(data, key));
	try {
		const first = await trigger({ args: relayArgs(up) });
		assert.equal(first.json.content, "好的");
		assert.deepEqual(surge.notifications, [], "不弹通知");
		const next = await trigger({ args: relayArgs(up), url: FOLLOW_UP(created(first.frames)), body: followUp("再问") });
		assert.equal(next.json.content, "好的");
		assert.deepEqual(talkOf(up.requests[1]), [said("user", "再问")]);
	} finally {
		globalThis.$persistentStore.write = write;
	}
});

// ---------- DeepSeek 原生联网、思考模式续聊与 Siri 来源引用卡片 ----------

test("DeepSeek 对话（deepseek-flash）：自动启用原生联网与读链接工具、透传来源卡片，并在追问时完整回传思考内容", async t => {
	const up = await startUpstream((req, res) => {
		if (up.requests.length === 1) {
			return reply(
				res,
				`\n\n${JSON.stringify({
					choices: [
						{
							finish_reason: "stop",
							message: {
								role: "assistant",
								reasoning_content: "第一轮联网思考",
								content: "DeepSeek V4.1-Flash 已原生支持联网搜索。",
								annotations: [
									{ type: "url_citation", url_citation: { url: "https://api-docs.deepseek.com/guides/web_tools/", title: "Web Tools | DeepSeek", start_index: 0, end_index: 10 } },
								],
								server_tool_calls: [{ index: 0, reasoning_content: "", calls: [{ index: 0, type: "deepseek_web_search", kind: "deep_search", status: "completed" }] }],
							},
						},
					],
				})}`,
			);
		}
		assert.equal(req.body.messages[2].reasoning_content, "第一轮联网思考", "第二轮追问带着 tools 时必须回传首轮 reasoning_content");
		return reply(res, { choices: [{ message: { role: "assistant", reasoning_content: "第二轮续聊思考", content: "还可以同时读取网页链接。" } }] });
	});
	t.after(async () => {
		surge.route = url => url;
		await up.close();
	});
	surge.reset();
	surge.route = url => url.replace("https://api.deepseek.com", up.url);

	const first = await trigger({ body: ask("嘿Siri用千问帮我搜索 DeepSeek"), args: { Provider: "deepseek", DeepSeekKey: "sk-ds-test" } });
	assert.equal(first.json.content, "DeepSeek V4.1-Flash 已原生支持联网搜索。");
	assert.deepEqual(up.requests[0].body.tools, DEEPSEEK_WEB_TOOLS);
	assert.equal(up.requests[0].body.thinking, undefined);

	const added = first.frames.filter(f => f.event.endsWith("text.annotations[].added")).map(f => f.data["session.response.choices[].items[].message.content[].text.annotations[].added"]);
	assert.deepEqual(added.map(a => a.annotation.url_citation), [{ index: 0, title: "Web Tools | DeepSeek", url: "https://api-docs.deepseek.com/guides/web_tools/" }]);

	const session = created(first.frames);
	const second = await trigger({ args: { Provider: "deepseek", DeepSeekKey: "sk-ds-test" }, url: FOLLOW_UP(session), body: followUp("还能干嘛", choiceOf(first.frames)) });
	assert.equal(second.json.content, "还可以同时读取网页链接。");
	assert.deepEqual(up.requests[1].body.tools, DEEPSEEK_WEB_TOOLS);
});

test("DeepSeek 对话（deepseek-flash）+ Gemini 画图：tools 同时携带 generate_image 与原生联网工具，画图和追问端到端走通", async t => {
	const jpeg = fakeJpeg(640, 480);
	const up = await startUpstream((req, res) => {
		if (req.url === "/v1beta/models/gemini-nano-banana-3:generateContent") {
			return reply(res, { candidates: [{ content: { role: "model", parts: [{ inlineData: { mimeType: "image/jpeg", data: bytesToBase64(jpeg) } }] }, finishReason: "STOP" }] });
		}
		if (up.requests.length === 1) {
			return reply(res, {
				choices: [
					{
						finish_reason: "tool_calls",
						message: {
							role: "assistant",
							reasoning_content: "决定画一只小熊猫",
							content: null,
							tool_calls: [{ id: "call_1", type: "function", function: { name: "generate_image", arguments: JSON.stringify({ prompt: "a red panda", caption: "画好了一只小熊猫" }) } }],
						},
					},
				],
			});
		}
		assert.equal(req.body.messages[2].reasoning_content, "决定画一只小熊猫", "画图轮之后追问也回传 reasoning_content");
		return reply(res, { choices: [{ message: { role: "assistant", reasoning_content: "继续对话", content: "已按要求说明。" } }] });
	});
	t.after(async () => {
		surge.route = url => url;
		await up.close();
	});
	surge.reset();
	surge.route = url => url.replace("https://api.deepseek.com", up.url).replace("https://generativelanguage.googleapis.com", up.url);

	const args = { Provider: "deepseek", DeepSeekKey: "sk-ds", ImageProvider: "gemini", GeminiKey: "AIza-g" };
	const first = await trigger({ body: ask("嘿Siri画一只小熊猫"), args });
	assert.equal(first.json.content, "画好了一只小熊猫");
	assert.ok(first.frames.some(f => f.event.endsWith("image_generator_call.completed")));
	assert.equal(up.requests[0].body.tools.length, 3);
	assert.equal(up.requests[0].body.tools[0].function.name, "generate_image");
	assert.deepEqual(up.requests[0].body.tools.slice(1), DEEPSEEK_WEB_TOOLS);

	const session = created(first.frames);
	const second = await trigger({ args, url: FOLLOW_UP(session), body: followUp("这是什么动物", choiceOf(first.frames)) });
	assert.equal(second.json.content, "已按要求说明。");
});

test("DeepSeek pro、创作与视觉智能均不带联网工具；视觉智能也不带画图工具；DeepSeek tools 被拒时退回普通对话", async t => {
	const up = await startUpstream((req, res) => {
		if (req.url === "/v1/chat/completions" && req.body.tools && JSON.stringify(req.body.messages).includes("拒收测试")) {
			return reply(res, { error: { message: "Unsupported parameter: tools" } }, 400);
		}
		return reply(res, openaiReply(req.body.messages[1].content.includes?.("写") ? COMPOSED : "正常回答"));
	});
	t.after(async () => {
		surge.route = url => url;
		await up.close();
	});
	surge.reset();
	surge.route = url => url.replace("https://api.deepseek.com", up.url);

	await trigger({ args: { Provider: "deepseek", DeepSeekKey: "sk-ds", DeepSeekModel: "deepseek-v4-pro" } });
	assert.equal("tools" in up.requests[0].body, false);

	await trigger({ args: { Provider: "deepseek", DeepSeekKey: "sk-ds" }, body: writeAsk("写个请假条") });
	assert.equal("tools" in up.requests[1].body, false);

	await trigger({ args: { Provider: "deepseek", DeepSeekKey: "sk-ds", ImageProvider: "grok", GrokKey: "g" }, headers: { "user-agent": AGENTS.vision }, body: visionBody([IMG]) });
	assert.equal("tools" in up.requests[2].body, false);

	const fallback = await trigger({ args: { Provider: "deepseek", DeepSeekKey: "sk-ds" }, body: ask("拒收测试") });
	assert.equal(fallback.json.content, "正常回答");
	assert.ok("tools" in up.requests[3].body);
	assert.equal("tools" in up.requests[4].body, false);
});
