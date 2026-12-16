import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { test } from "node:test";
import vm from "node:vm";
import { build } from "esbuild";
import { bundleOptions } from "../bundle-options.mjs";
import { bytesToBase64 } from "../src/bytes.mjs";
import { IMAGE_HOST, IMAGE_PATH } from "../src/constants.mjs";
import { runPage } from "./fake-dom.mjs";
import { createGlassEnv } from "./glass-env.mjs";
import { argString, composeBody, fakePng, joinDeltas, parseFrames, reply, siriBody, startFakeProvider, startUpstream } from "./helpers.mjs";
import { openPanel } from "./panel-harness.mjs";
import { createSurge } from "./surge-env.mjs";

/**
 * 测试最终发布的打包文件：和 build.mjs 用同一份选项在内存里打包，
 * 再放进一个只有 Surge 全局变量（没有 Node 的 require / process / Buffer）的沙盒里执行。
 */
const { outputFiles } = await build({ ...bundleOptions, write: false, logLevel: "silent" });
const code = Object.fromEntries(outputFiles.map(file => [basename(file.path), file.text]));

/** 在沙盒里跑一个打包文件，返回 $done 收到的参数；logs 收集脚本打出的全部日志；body 是对象时转成 JSON，是文字时原样使用 */
function runBundle(file, { surge, logs = [], argument, body, url = "https://prod-yabuli.qianwen.com/v1/sessions/responses", headers = {}, trigger, method = "POST" }) {
	surge.done.length = 0;
	const sandbox = {
		...surge.globals,
		console: { log: (...args) => logs.push(args.join(" ")) },
		setTimeout,
		clearTimeout,
		$argument: argument,
		$trigger: trigger,
		$request: { url, method, headers, body: body === undefined || typeof body === "string" ? body : JSON.stringify(body) },
	};
	vm.createContext(sandbox);
	vm.runInContext(code[file], sandbox, { filename: file });
	return surge.waitDone();
}

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const ask = siriBody([{ type: "text", text: "嘿Siri你好" }]);
const openaiReply = content => ({ choices: [{ message: { content } }] });
const toolCall = args => ({ choices: [{ message: { content: null, tool_calls: [{ type: "function", function: { name: "generate_image", arguments: JSON.stringify(args) } }] } }] });

test("打包文件：五个脚本，不依赖 Node（没有 require / import / process 调用）、只含 ASCII、体积合理", () => {
	assert.deepEqual(Object.keys(code).sort(), ["SiriLLM.account.js", "SiriLLM.image.js", "SiriLLM.panel.js", "SiriLLM.request.js", "SiriLLM.web.js"]);
	for (const [name, text] of Object.entries(code)) {
		assert.ok(!/\brequire\(/.test(text), `${name} 不应有 require`);
		assert.ok(!/^\s*(import|export)\s/m.test(text), `${name} 不应有 ES 模块语句`);
		assert.ok(!text.includes("node-fetch") && !text.includes("fetch-cookie"), `${name} 不应带进 Node 专用依赖`);
		assert.ok(!/[^\x00-\x7f]/.test(text), `${name} 应该只含 ASCII（中文被转义），避免编码问题`);
		assert.ok(text.length < 200_000, `${name} 太大：${text.length}`);
	}
});

test("打包文件：都是严格模式，由选项固定，不随上级目录里的 tsconfig 变", () => {
	assert.equal(bundleOptions.tsconfigRaw?.compilerOptions?.alwaysStrict, true);
	for (const [name, text] of Object.entries(code)) assert.ok(text.startsWith('"use strict";'), `${name} 应以 "use strict" 开头`);
});

test("请求脚本（打包后）：完整走通一次 Siri 请求", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("来自打包文件的回答")));
	t.after(() => up.close());
	const surge = createSurge();
	const out = await runBundle("SiriLLM.request.js", { surge, body: ask, argument: argString({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m", RelayKey: "k" }) });
	assert.equal(surge.done.length, 1);
	assert.equal(out.response.status, 200);
	assert.equal(joinDeltas(parseFrames(out.response.body)).json.content, "来自打包文件的回答");
	assert.equal(JSON.parse(surge.store.get("SiriLLM")).ok, 1);
});

test("请求脚本（打包后）：追问发往带会话号的地址，取回前文接着聊，响应沿用会话号、不再发 session.created", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply(`第${up.requests.length}次回答`)));
	t.after(() => up.close());
	const surge = createSurge();
	const argument = argString({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m", RelayKey: "k" });
	const first = parseFrames((await runBundle("SiriLLM.request.js", { surge, body: ask, argument })).response.body);
	const session = first.find(f => f.event === "session.created").data["session.created"].id;
	const url = `https://prod-yabuli.qianwen.com/v1/sessions/${session}/responses`;
	const body = { ...siriBody([{ type: "text", text: "你是什么模型" }]), previous_choice_id: "choice_x" };
	const next = parseFrames((await runBundle("SiriLLM.request.js", { surge, url, body, argument })).response.body);
	assert.equal(next[0].event, "session.response.created");
	assert.equal(next[0].data["session.response.created"].session_id, session);
	assert.equal(joinDeltas(next).json.content, "第2次回答");
	assert.deepEqual(up.requests[1].body.messages.slice(1), [{ role: "user", content: "你好" }, { role: "assistant", content: "第1次回答" }, { role: "user", content: "你是什么模型" }]);
});

test("请求脚本（打包后）：配置有问题时显示原因；看不懂的请求原样放行", async () => {
	const surge = createSurge();
	const out = await runBundle("SiriLLM.request.js", { surge, body: ask, argument: argString({ Provider: "claude" }) });
	assert.equal(joinDeltas(parseFrames(out.response.body)).json.content, "还没配置好\n原因：Claude 的密钥（ClaudeKey）没填。\n处理：请在 Surge 的模块参数里补上。");
	// 沙盒里创建的对象原型不同，deepEqual 会误报，所以比较序列化结果
	const passThrough = await runBundle("SiriLLM.request.js", { surge, body: { hello: 1 }, argument: argString({ Provider: "grok", GrokKey: "k" }) });
	assert.equal(JSON.stringify(passThrough), "{}");
	assert.equal(surge.notifications.length, 1, "配置有问题显示在 Siri 里不弹通知；放行才弹一条");
	assert.equal(surge.notifications[0].title, "Siri 大模型");
	assert.equal(surge.notifications[0].subtitle, "请求格式看不懂，已交给千问");
	assert.equal(surge.calls.length, 0);
});

test("画图（打包后）：请求脚本生成图片并存本地，图片脚本再把同样的字节取回来", async t => {
	const png = fakePng(1024, 768, 3000);
	const up = await startFakeProvider({
		chat: () => ({ body: toolCall({ prompt: "a baby penguin", caption: "一只小企鹅" }) }),
		image: () => ({ body: { data: [{ b64_json: bytesToBase64(png) }] } }),
	});
	t.after(() => up.close());
	const surge = createSurge();
	const argument = argString({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "chat", RelayKey: "k", ImageProvider: "relay", ImageModel: "img" });
	const out = await runBundle("SiriLLM.request.js", { surge, body: siriBody([{ type: "text", text: "嘿Siri让千问换一个小企鹅" }]), argument });
	const frames = parseFrames(out.response.body);
	assert.ok(frames.some(f => f.event.endsWith("image_generator_call.completed")));
	assert.equal(joinDeltas(frames).json.content, "一只小企鹅");
	const url = frames.find(f => f.event.endsWith("images[].added")).data["session.response.choices[].items[].image_generator_call.images[].added"].image.url;
	assert.ok(url.startsWith(`https://${IMAGE_HOST}${IMAGE_PATH}`));

	const served = await runBundle("SiriLLM.image.js", { surge, url, argument: argString({ LogLevel: "WARN" }) });
	assert.equal(served.response.status, 200);
	assert.equal(served.response.headers["Content-Type"], "image/png");
	assert.equal(Object.prototype.toString.call(served.response.body), "[object Uint8Array]");
	assert.deepEqual([...served.response.body], [...png]);
});

test("画图（打包后）：超过 3 MB 的大图分块存下（每块不超过 4MB），图片脚本再原样取回", async t => {
	const png = fakePng(4000, 3000, 7_000_000);
	for (let i = 33; i < png.length; i++) png[i] = (i * 31 + 7) & 255;
	const up = await startFakeProvider({
		chat: () => ({ body: toolCall({ prompt: "a big penguin", caption: "一只大企鹅" }) }),
		image: () => ({ body: { data: [{ b64_json: bytesToBase64(png) }] } }),
	});
	t.after(() => up.close());
	const surge = createSurge();
	const argument = argString({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "chat", RelayKey: "k", ImageProvider: "relay", ImageModel: "img" });
	const out = await runBundle("SiriLLM.request.js", { surge, body: siriBody([{ type: "text", text: "嘿Siri让千问换一个大企鹅" }]), argument });
	const frames = parseFrames(out.response.body);
	assert.ok(frames.some(f => f.event.endsWith("image_generator_call.completed")));
	const url = frames.find(f => f.event.endsWith("images[].added")).data["session.response.choices[].items[].image_generator_call.images[].added"].image.url;
	assert.equal([...surge.store.keys()].filter(key => key.startsWith("SiriLLMImage_")).length, 4);

	const served = await runBundle("SiriLLM.image.js", { surge, url, argument: argString({ LogLevel: "WARN" }) });
	assert.equal(served.response.status, 200);
	assert.ok(Buffer.from(served.response.body).equals(Buffer.from(png)));
});

test("账号信息脚本（打包后）：账号名换成模型名和余额，id 沿用 JWT 里的值", async t => {
	const up = await startFakeProvider({ other: () => ({ body: { is_available: true, balance_infos: [{ currency: "CNY", total_balance: "88.80" }] } }) });
	t.after(() => up.close());
	const surge = createSurge();
	surge.route = url => url.replace("https://api.deepseek.com", up.url);
	const token = `h.${Buffer.from(JSON.stringify({ sub: "1793813883774883824" })).toString("base64url")}.s`;
	const out = await runBundle("SiriLLM.account.js", {
		surge,
		url: "https://oauth2-open.qianwen.com/gateway/oauth2/me",
		headers: { authorization: `Bearer ${token}` },
		argument: argString({ Provider: "deepseek", DeepSeekKey: "sk-ds-1234567890" }),
	});
	assert.deepEqual(JSON.parse(out.response.body), { id: "1793813883774883824", name: "deepseek-flash · ¥88.80" });
});

test("面板脚本（打包后）：自动刷新不发对话请求，点刷新才测试", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("pong")));
	t.after(() => up.close());
	const surge = createSurge();
	const argument = argString({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m" });
	const auto = await runBundle("SiriLLM.panel.js", { surge, argument, trigger: "auto-interval" });
	assert.equal(surge.calls.length, 0);
	assert.equal(auto.title, "Siri 大模型");
	const button = await runBundle("SiriLLM.panel.js", { surge, argument, trigger: "button" });
	assert.equal(surge.calls.length, 1);
	assert.match(button.content, /测试 {2}成功/);
});

const WEB_ORIGIN = "https://oauth2-open.qianwen.com";
const isAscii = text => ![...text].some(char => char.charCodeAt(0) > 127);
// 页面里各段 <script> 的内容
const scriptsOf = html => [...html.matchAll(/<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/g)].map(match => match[1]);
/** 用面板页面的方式调用面板脚本的接口（同站、带令牌） */
const webCall = (surge, action, { logs = [], argument, token, body = "{}" } = {}) =>
	runBundle("SiriLLM.web.js", { surge, logs, argument, method: "POST", url: `${WEB_ORIGIN}/siri-llm/api/${action}`, headers: { "x-siri-token": token, "sec-fetch-site": "same-origin" }, body });

test("设置面板（打包后）：入口直接跳到面板页；页面脚本放进假浏览器，经由打包后的接口，完整走通「选模型 → 测试 → 保存」", async t => {
	const up = await startFakeProvider({
		chat: () => ({ body: openaiReply("打包后的测试回答") }),
		other: () => ({ body: { data: [{ id: "bundle-model-b" }, { id: "bundle-model-a" }] } }),
	});
	t.after(() => up.close());
	const surge = createSurge();
	const args = { Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m1", RelayKey: "bundle-secret-key" };
	const argument = argString(args);

	const entry = await runBundle("SiriLLM.web.js", { surge, method: "GET", url: `${WEB_ORIGIN}/gateway/oauth/banned`, argument });
	assert.equal(entry.response.status, 302);
	assert.equal(surge.notifications.length, 0);
	const link = entry.response.headers.Location;
	const token = new URL(link).searchParams.get("t");
	const page = await runBundle("SiriLLM.web.js", { surge, method: "GET", url: link, argument });
	assert.equal(page.response.status, 200);
	const [glassScript, script] = scriptsOf(page.response.body);
	assert.ok(isAscii(glassScript) && isAscii(script), "打包后放进页面的脚本全是 ASCII");

	// 压缩后的主题脚本在假浏览器里能正常切换高斯模糊 / 简约主题并联动 Safari 顶栏颜色
	const look = createGlassEnv();
	look.run(glassScript);
	assert.equal(look.api().look().theme, "glass");
	assert.deepEqual(look.themeColors(), ["#eef2f6", "#eef2f6", "#0f131a"]);
	look.api().set({ theme: "minimal" });
	assert.equal(look.documentElement.classList.contains("theme-minimal"), true);
	assert.deepEqual(look.themeColors(), ["#f2f2f7", "#f2f2f7", "#000000"]);

	// 页面脚本的请求交给打包后的面板脚本处理（走路由、令牌检查、跨站检查）
	const transport = async (action, init) => {
		const done = await runBundle("SiriLLM.web.js", { surge, method: "POST", url: `${WEB_ORIGIN}/siri-llm/api/${action}`, headers: { ...init.headers, "sec-fetch-site": "same-origin" }, body: init.body, argument });
		return { status: done.response.status, json: async () => JSON.parse(done.response.body) };
	};
	const panel = await openPanel({ args, runner: env => runPage(script, env), transport });
	assert.deepEqual(panel.tabNames(), ["概览", "模型", "提示词", "接管", "设置"]);
	assert.deepEqual(panel.titles(), ["数据", "接管状态", "最近请求"]);
	assert.ok(panel.calls.every(call => call.headers["X-Siri-Token"] === token), "页面脚本用的是入口跳转地址里的令牌");
	assert.equal(panel.input("对话模型", "密钥").attrs.placeholder, "已填写 bund…-key");

	panel.button("选择").click();
	await panel.settle();
	assert.deepEqual(panel.sheetItems(), ["bundle-model-a", "bundle-model-b"]);
	panel
		.sheet()
		.findAll(element => element.hasClass("pick") && element.textContent === "bundle-model-b")[0]
		.click();
	panel.button("发送测试").click();
	await panel.settle();
	assert.equal(panel.section("测试连接").querySelector(".reply").textContent, "打包后的测试回答");
	assert.equal(up.requests.find(request => request.url.endsWith("/chat/completions")).body.model, "bundle-model-b", "测试用的是还没保存的草稿");
	assert.equal(surge.store.has("SiriLLMSettings"), false);

	panel.button("保存").click();
	await panel.settle();
	assert.equal(panel.toast().textContent, "已保存");
	assert.deepEqual(JSON.parse(surge.store.get("SiriLLMSettings")), { RelayModel: "bundle-model-b" });
	assert.equal(panel.app.querySelector(".sub").textContent, "中转 · bundle-model-b");
	assert.equal(panel.value("关于", "版本"), version, "打包时把 package.json 里的版本号放进了面板");
	assert.ok(!panel.dump().includes("bundle-secret-key"), "页面里没有密钥明文");
});

test("设置面板（打包后）：没有令牌或令牌错误时页面给 403、接口给 401；不是同站发起的请求给 403", async () => {
	const surge = createSurge();
	const argument = argString({ Provider: "grok" });
	const entry = await runBundle("SiriLLM.web.js", { surge, method: "GET", url: `${WEB_ORIGIN}/gateway/oauth/banned`, argument });
	const token = new URL(entry.response.headers.Location).searchParams.get("t");

	const noToken = await runBundle("SiriLLM.web.js", { surge, method: "GET", url: `${WEB_ORIGIN}/siri-llm/`, argument });
	assert.equal(noToken.response.status, 403);
	assert.ok(!noToken.response.body.includes("<script"));
	assert.equal((await webCall(surge, "state", { argument, token: "0".repeat(32) })).response.status, 401);
	assert.equal((await webCall(surge, "state", { argument })).response.status, 401);
	assert.equal((await webCall(surge, "state", { argument, token })).response.status, 200);
	const crossSite = await runBundle("SiriLLM.web.js", { surge, argument, method: "POST", url: `${WEB_ORIGIN}/siri-llm/api/save`, headers: { "x-siri-token": token, "sec-fetch-site": "cross-site" }, body: '{"set":{"GrokModel":"evil"}}' });
	assert.equal(crossSite.response.status, 403);
	assert.equal(surge.store.has("SiriLLMSettings"), false);
});

test("密钥不会出现在任何日志里（五个脚本、日志开到最详细也一样）", async t => {
	const holder = {};
	const up = await startFakeProvider({
		chat: () => ({ body: toolCall({ prompt: "p", caption: "c" }) }),
		image: () => ({ body: { data: [{ b64_json: bytesToBase64(fakePng(64, 64)) }] } }),
		other: () => ({ body: { is_available: true, balance_infos: [{ currency: "CNY", total_balance: "1.00" }] } }),
	});
	holder.url = up.url;
	t.after(() => up.close());
	const secret = "sk-SECRET-1234567890abcdef";
	const argument = argString({ Provider: "deepseek", DeepSeekKey: secret, ImageProvider: "relay", RelayURL: `${up.url}/v1`, RelayKey: secret, ImageModel: "img", LogLevel: "ALL" });
	const logs = [];
	const surge = createSurge();
	surge.route = url => url.replace("https://api.deepseek.com", up.url);
	const out = await runBundle("SiriLLM.request.js", { surge, logs, body: ask, argument });
	const url = parseFrames(out.response.body).find(f => f.event.endsWith("images[].added")).data["session.response.choices[].items[].image_generator_call.images[].added"].image.url;
	await runBundle("SiriLLM.image.js", { surge, logs, url, argument });
	await runBundle("SiriLLM.account.js", { surge, logs, url: "https://oauth2-open.qianwen.com/gateway/oauth2/me", argument });
	await runBundle("SiriLLM.panel.js", { surge, logs, argument, trigger: "button" });

	// 设置面板脚本：入口、页面、各个接口（其中的测试、模型列表、画图都会真的发请求）
	const webResponses = [await runBundle("SiriLLM.web.js", { surge, logs, argument, method: "GET", url: `${WEB_ORIGIN}/gateway/oauth/banned` })];
	const link = webResponses[0].response.headers.Location;
	const webToken = new URL(link).searchParams.get("t");
	webResponses.push(await runBundle("SiriLLM.web.js", { surge, logs, argument, method: "GET", url: link }));
	for (const action of ["state", "test", "models", "draw", "balance", "save", "state"]) webResponses.push(await webCall(surge, action, { logs, argument, token: webToken }));
	assert.equal(webResponses.at(-3).response.status, 200);
	assert.ok(JSON.parse(webResponses.at(-1).response.body).secrets.DeepSeekKey, "状态里知道密钥已填写");
	assert.ok(!JSON.stringify(webResponses).includes("SECRET"), "设置面板的响应里出现了密钥");
	assert.ok(!JSON.stringify(webResponses).includes("1234567890abcdef"), "设置面板的响应里出现了密钥的一部分");
	assert.ok(!logs.join(" ").includes(webToken), "日志里出现了面板令牌");
	assert.ok(logs.length >= 4, "日志级别 ALL 时应该有日志输出");
	assert.ok(!logs.join("\n").includes("1234567890abcdef"), "日志里出现了密钥的一部分");
	assert.ok(!logs.join("\n").includes("SECRET"), "日志里出现了密钥的一部分");
});

test("请求脚本（打包后）：写作工具的「撰写」请求按 {body, refinements} 返回，状态里标明是创作", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("正文第一行\n正文第二行\n@@@\n甲\n乙\n丙")));
	t.after(() => up.close());
	const surge = createSurge();
	const argument = argString({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m", RelayKey: "k" });
	const out = await runBundle("SiriLLM.request.js", { surge, body: composeBody([{ type: "text", text: "写点什么" }]), argument });
	assert.equal(surge.done.length, 1);
	assert.equal(out.response.status, 200);
	assert.deepEqual(joinDeltas(parseFrames(out.response.body)).json, { body: "正文第一行\n正文第二行", refinements: ["甲", "乙", "丙"] });
	assert.equal(JSON.parse(surge.store.get("SiriLLM")).last.feature, "compose");
	assert.ok(up.requests[0].body.messages[0].content.includes("另起一行只写 @@@"), "模型拿到了输出格式的要求");
});

test("请求脚本（打包后）：DeepSeek 原生联网搜索、引用卡片、思考模式续聊与 Gemini 画图共同走通", async t => {
	const jpeg = fakePng(640, 480, 900);
	const up = await startUpstream((req, res) => {
		if (req.url === "/v1beta/models/gemini-nano-banana-3:generateContent") {
			return reply(res, { candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: bytesToBase64(jpeg) } }] }, finishReason: "STOP" }] });
		}
		if (up.requests.length === 1) {
			return reply(res, {
				choices: [
					{
						message: {
							reasoning_content: "搜索并整理结果",
							content: "搜索回答",
							annotations: [{ type: "url_citation", url_citation: { url: "https://api-docs.deepseek.com", title: "DeepSeek API" } }],
						},
					},
				],
			});
		}
		assert.equal(req.body.messages[2].reasoning_content, "搜索并整理结果");
		return reply(res, toolCall({ prompt: "a snow fox", caption: "一只雪狐" }));
	});
	t.after(() => up.close());
	const surge = createSurge();
	surge.route = url => url.replace("https://api.deepseek.com", up.url).replace("https://generativelanguage.googleapis.com", up.url);
	const argument = argString({ Provider: "deepseek", DeepSeekKey: "sk-ds-bundle", ImageProvider: "gemini", GeminiKey: "AIza-bundle" });

	const first = await runBundle("SiriLLM.request.js", { surge, body: siriBody([{ type: "text", text: "嘿Siri用千问帮我搜索 DeepSeek" }]), argument });
	const firstFrames = parseFrames(first.response.body);
	assert.equal(joinDeltas(firstFrames).json.content, "搜索回答");
	const added = firstFrames.filter(f => f.event.endsWith("text.annotations[].added"));
	assert.equal(added.length, 1);
	assert.equal(added[0].data[added[0].event].annotation.url_citation.url, "https://api-docs.deepseek.com");
	const session = firstFrames.find(f => f.event === "session.created").data["session.created"].id;
	const chat1 = up.requests.find(r => r.url === "/v1/chat/completions");
	assert.equal(chat1.body.tools.length, 3);
	assert.equal(chat1.body.tools[0].function.name, "generate_image");

	const second = await runBundle("SiriLLM.request.js", {
		surge,
		url: `https://prod-yabuli.qianwen.com/v1/sessions/${session}/responses`,
		body: siriBody([{ type: "text", text: "帮我画一只雪狐" }]),
		argument,
	});
	const secondFrames = parseFrames(second.response.body);
	assert.ok(secondFrames.some(f => f.event.endsWith("image_generator_call.completed")));
	assert.equal(joinDeltas(secondFrames).json.content, "一只雪狐");
});
