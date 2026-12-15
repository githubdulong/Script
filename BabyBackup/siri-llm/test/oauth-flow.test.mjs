import assert from "node:assert/strict";
import { test } from "node:test";
import { setInput, surge } from "./surge-global.mjs";
import { bytesToBase64 } from "../src/bytes.mjs";
import { run as request } from "../src/main.mjs";
import { readCredentials } from "../src/oauth.mjs";
import { readSettings } from "../src/settings.mjs";
import { buildView, handleApi } from "../src/web-api.mjs";
import { argString, fakePng, joinDeltas, parseFrames, reply, siriBody, startUpstream } from "./helpers.mjs";
import { openPanel } from "./panel-harness.mjs";

const b64url = text => Buffer.from(text).toString("base64url");
const makeJwt = payload => `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify(payload))}.sig`;
const fresh = args => {
	surge.reset();
	surge.route = url => url;
	globalThis.$argument = argString(args);
};
const api = (action, body) => handleApi(action, body === undefined ? undefined : JSON.stringify(body));
const rejects = (promise, status, pattern) =>
	assert.rejects(promise, error => {
		assert.equal(error.status, status);
		assert.match(error.message, pattern);
		return true;
	});
const saveOAuth = credentials => surge.store.set("SiriLLMOAuth", JSON.stringify(credentials));
const SSE_REPLY = [
	{ type: "response.output_text.delta", delta: "订阅" },
	{ type: "response.output_text.delta", delta: "回答" },
	{ type: "response.completed", response: { id: "r", output: [] } },
]
	.map(item => `event: ${item.type}\ndata: ${JSON.stringify(item)}`)
	.join("\n\n");
const routeTo = (mapping, target) => url => {
	for (const [prefix, replacement] of Object.entries(mapping)) if (url.startsWith(prefix)) return replacement + url.slice(prefix.length);
	return url;
};

test("state：订阅登录未登录时配置未就绪，原因指向模型页；服务商清单带 oauth 标记和默认订阅模型", async () => {
	fresh({ Provider: "openai", OpenAIAuth: "oauth" });
	const view = await api("state");
	assert.equal(view.values.OpenAIAuth, "oauth");
	assert.equal(view.values.OpenAIOAuthModel, "gpt-6-codex");
	assert.equal(view.config.ok, false);
	assert.equal(view.config.error, "还没有登录 ChatGPT 订阅账号，请在「模型」页登录。");
	assert.equal(view.status.accountName, "GPT · 未配置");
	assert.deepEqual(view.oauth, { openai: { loggedIn: false }, claude: { loggedIn: false } });
	const by = id => view.providers.find(item => item.id === id);
	assert.equal(by("openai").oauth, true);
	assert.equal(by("openai").oauthModel, "gpt-6-codex");
	assert.equal(by("claude").oauth, true);
	assert.equal(by("claude").oauthModel, "claude-sonnet-5-5");
	assert.equal("oauth" in by("grok"), false);
	assert.ok(!JSON.stringify(view).includes("SiriLLMOAuth"), "状态里没有令牌存储");
});

test("save：登录方式和订阅模型名能保存；别名规范成 oauth，乱填整批拒绝", async () => {
	fresh({ Provider: "openai" });
	let view = await api("save", { set: { OpenAIAuth: "subscription", OpenAIOAuthModel: "my-codex", ClaudeAuth: "oauth" } });
	assert.equal(view.values.OpenAIAuth, "oauth");
	assert.equal(view.values.OpenAIOAuthModel, "my-codex");
	assert.equal(view.values.ClaudeAuth, "oauth");
	assert.deepEqual([readSettings().OpenAIAuth, readSettings().ClaudeAuth], ["oauth", "oauth"]);
	await rejects(api("save", { set: { OpenAIAuth: "magic" } }), 400, /GPT 的登录方式只能选 apikey（API 密钥）或 oauth（订阅登录）/);
	await rejects(api("save", { set: { ClaudeOAuthModel: "a b" } }), 400, /Claude 的订阅模型名称里不能有空格/);
});

test("oauth-start / oauth-exchange：面板接口走完整登录流程；状态和响应里没有令牌；不支持的登录方式 400", async t => {
	const idToken = makeJwt({ "https://api.openai.com/auth": { chatgpt_account_id: "acct-9999" } });
	const up = await startUpstream((req, res) => (req.url === "/oauth/token" ? reply(res, { access_token: "at-secret-1", refresh_token: "rt-secret-1", id_token: idToken, expires_in: 3600 }) : reply(res, {}, 404)));
	t.after(() => up.close());
	fresh({ Provider: "openai", OpenAIAuth: "oauth" });
	surge.route = routeTo({ "https://auth.openai.com": up.url });
	const started = await api("oauth-start", { provider: "openai" });
	assert.equal(started.ok, true);
	assert.equal(started.provider, "openai");
	assert.match(started.url, /^https:\/\/auth\.openai\.com\/oauth\/authorize\?/);
	assert.equal(started.redirectURI, "http://localhost:1455/auth/callback");
	const exchanged = await api("oauth-exchange", { provider: "openai", callback: `http://localhost:1455/auth/callback?code=CODE&state=${started.state}` });
	assert.equal(exchanged.ok, true);
	assert.equal(exchanged.oauth.loggedIn, true);
	assert.equal(exchanged.oauth.accountHint, "acct…9999");
	assert.equal(exchanged.view.config.ok, true);
	assert.equal(exchanged.view.oauth.openai.loggedIn, true);
	const text = JSON.stringify(exchanged);
	assert.ok(!text.includes("at-secret-1") && !text.includes("rt-secret-1"), "接口响应里不能有令牌");
	assert.equal(readCredentials("openai").access_token, "at-secret-1");

	await rejects(api("oauth-start", { provider: "grok" }), 400, /不支持订阅登录/);
	await rejects(api("oauth-start", { provider: "toString" }), 400, /不支持订阅登录/);
	await rejects(api("oauth-exchange", { provider: "openai", callback: "http://localhost:1455/auth/callback?code=x&state=wrong" }), 400, /过期|不是从当前面板发起/);
});

test("oauth-import / oauth-logout：导入命令行工具的登录文件后配置就绪，退出登录后回到未登录", async () => {
	fresh({ Provider: "openai", OpenAIAuth: "oauth", OpenAIOAuthModel: "gpt-6-codex" });
	const idToken = makeJwt({ "https://api.openai.com/auth": { chatgpt_account_id: "acct-import" } });
	const imported = await api("oauth-import", { provider: "openai", text: JSON.stringify({ tokens: { access_token: "at-import", refresh_token: "rt-import", id_token: idToken, account_id: "acct-import" } }) });
	assert.equal(imported.ok, true);
	assert.equal(imported.view.config.ok, true);
	assert.equal(imported.view.oauth.openai.loggedIn, true);
	assert.ok(!JSON.stringify(imported).includes("at-import"));
	assert.equal(imported.view.status.accountName, "gpt-6-codex");

	const loggedOut = await api("oauth-logout", { provider: "openai" });
	assert.equal(loggedOut.ok, true);
	assert.equal(loggedOut.view.config.ok, false);
	assert.equal(loggedOut.view.oauth.openai.loggedIn, false);
	assert.equal(readCredentials("openai"), null);
	await rejects(api("oauth-import", { provider: "openai", text: "oops" }), 400, /不是 JSON/);
});

test("test：用草稿里的订阅登录设置测一次；测试请求走订阅接口，刷新后的令牌能写回存储", async t => {
	const up = await startUpstream((req, res) => {
		if (req.url === "/oauth/token") return reply(res, { access_token: "fresh-at", refresh_token: "fresh-rt", expires_in: 3600 });
		if (req.url === "/backend-api/codex/responses") {
			res.writeHead(200, { "content-type": "text/event-stream" });
			res.end(`${SSE_REPLY}\n\n`);
			return;
		}
		reply(res, {}, 404);
	});
	t.after(() => up.close());
	fresh({ Provider: "grok", GrokKey: "xai-key" });
	surge.route = routeTo({ "https://chatgpt.com": up.url, "https://auth.openai.com": up.url });
	saveOAuth({ openai: { access_token: "old-at", refresh_token: "rt-1", expires_at: Date.now() - 1000, account_id: "acct-1" } });
	const result = await api("test", { values: { Provider: "openai", OpenAIAuth: "oauth", OpenAIOAuthModel: "gpt-6-codex" }, prompt: "你好" });
	assert.equal(result.ok, true);
	assert.equal(result.reply, "订阅回答");
	assert.equal(result.label, "GPT");
	assert.equal(result.model, "gpt-6-codex");
	assert.equal(up.requests[0].url, "/oauth/token", "先刷新过期的令牌");
	assert.equal(up.requests[1].url, "/backend-api/codex/responses");
	assert.equal(up.requests[1].headers.authorization, "Bearer fresh-at");
	assert.equal(readCredentials("openai").access_token, "fresh-at");
	assert.deepEqual(readSettings(), {}, "测试不保存草稿");

	const view = await api("state");
	assert.equal(view.config.ok, true, "草稿测过以后，已保存的设置仍然是 grok");
	assert.equal(view.config.label, "Grok");

	const models = await api("models", { values: { Provider: "openai", OpenAIAuth: "oauth" } });
	assert.deepEqual(models, { ok: false, error: "订阅登录不支持列出模型，请直接填写模型名。" });
});

test("reset 不清订阅登录；令牌只进不出：state / save / oauth 接口的响应里都没有令牌", async () => {
	fresh({ Provider: "openai", OpenAIAuth: "oauth", OpenAIKey: "sk-api-secret" });
	saveOAuth({ openai: { access_token: "at-TOP-SECRET", refresh_token: "rt-TOP-SECRET", expires_at: Date.now() + 3600_000, account_id: "acct-1" } });
	const responses = [await api("state"), await api("save", { set: { Timeout: "70" } }), buildView(), await api("oauth-logout", { provider: "openai" }), await api("state")];
	const text = JSON.stringify(responses);
	assert.ok(text.length > 1000);
	assert.ok(!text.includes("TOP-SECRET"), "响应里出现了令牌");
	assert.ok(!text.includes("sk-api-secret"), "响应里出现了密钥");
});

test("设置面板：切换到订阅登录后显示登录状态和登录入口；开始登录、粘贴回调地址完成登录、退出登录", async t => {
	const idToken = makeJwt({ "https://api.openai.com/auth": { chatgpt_account_id: "acct-panel-7777" } });
	const up = await startUpstream((req, res) => (req.url === "/oauth/token" ? reply(res, { access_token: "at-panel", refresh_token: "rt-panel", id_token: idToken, expires_in: 3600 }) : reply(res, {}, 404)));
	t.after(() => up.close());
	surge.route = routeTo({ "https://auth.openai.com": up.url });
	const panel = await openPanel({ args: { Provider: "openai" } });
	panel.go("模型");
	assert.deepEqual(panel.labels("对话模型"), ["服务商", "模型", "密钥"]);
	assert.equal(panel.input("对话模型", "模型").value, "gpt-6-luna");
	panel.cardButton("对话模型", "订阅登录").click();
	assert.deepEqual(panel.labels("对话模型"), ["服务商", "模型", "登录状态", "导入令牌"]);
	assert.equal(panel.input("对话模型", "模型").value, "gpt-6-codex");
	assert.equal(panel.value("对话模型", "登录状态"), "未登录");
	assert.equal(panel.barCount(), "1 项未保存");

	panel.cardButton("对话模型", "开始登录").click();
	await panel.settle();
	const start = panel.calls.find(call => call.action === "oauth-start");
	assert.deepEqual(start.body, { provider: "openai" });
	const link = panel.section("对话模型").findAll(element => element.tagName === "A" && element.textContent === "打开登录页")[0];
	assert.ok(link, "应该有「打开登录页」链接");
	assert.match(link.attrs.href, /^https:\/\/auth\.openai\.com\/oauth\/authorize\?/);
	const state = new URL(link.attrs.href).searchParams.get("state");
	panel.type(panel.areaOf("对话模型", "回调地址"), `http://localhost:1455/auth/callback?code=CODE&state=${state}`);
	panel.cardButton("对话模型", "完成登录").click();
	await panel.settle();
	assert.equal(panel.value("对话模型", "登录状态"), "已登录 acct…7777");
	assert.equal(panel.toast().textContent, "已登录");
	assert.equal(panel.calls.find(call => call.action === "oauth-exchange").body.provider, "openai");
	assert.equal(panel.barCount(), "1 项未保存", "登录后登录方式的草稿还在，等用户点保存");

	panel.cardButton("对话模型", "退出登录").click();
	await panel.settle();
	assert.ok(panel.dialog(), "退出前要确认");
	panel.answer("退出");
	await panel.settle();
	assert.equal(panel.value("对话模型", "登录状态"), "未登录");
	assert.equal(panel.toast().textContent, "已退出登录");
	assert.equal(readCredentials("openai"), null);
});

test("设置面板：订阅登录状态下导入令牌、测试连接；页面上不出现令牌；概览显示登录状态", async t => {
	const idToken = makeJwt({ "https://api.openai.com/auth": { chatgpt_account_id: "acct-import-8888" } });
	const up = await startUpstream((req, res) => {
		if (req.url === "/backend-api/codex/responses") {
			res.writeHead(200, { "content-type": "text/event-stream" });
			res.end(`${SSE_REPLY}\n\n`);
			return;
		}
		reply(res, {}, 404);
	});
	t.after(() => up.close());
	surge.route = routeTo({ "https://chatgpt.com": up.url });
	const panel = await openPanel({ args: { Provider: "openai", OpenAIAuth: "oauth", OpenAIOAuthModel: "gpt-6-codex" } });
	assert.equal(panel.heroValue("登录状态"), "未登录");
	assert.equal(panel.hero().querySelector(".badge").textContent, "未配置");
	assert.equal(panel.hero().querySelector(".banner").textContent, "还没有登录 ChatGPT 订阅账号，请在「模型」页登录。");
	panel.button("测试连接").click();
	await panel.settle();
	assert.match(panel.hero().querySelector(".reply").textContent, /还没有登录 ChatGPT 订阅账号/);

	panel.go("模型");
	const disclosure = panel.section("对话模型").findAll(element => element.hasClass("disclosure") && element.textContent.includes("导入令牌"))[0];
	disclosure.click();
	const credentials = JSON.stringify({ tokens: { access_token: "at-import-panel", refresh_token: "rt-import-panel", id_token: idToken, account_id: "acct-import-8888" } });
	panel.type(panel.areaOf("对话模型", "令牌内容"), credentials);
	panel.cardButton("对话模型", "导入令牌").click();
	await panel.settle();
	assert.equal(panel.value("对话模型", "登录状态"), "已登录 acct…8888");
	assert.equal(panel.toast().textContent, "已导入");
	assert.ok(!panel.dump().includes("at-import-panel") && !panel.dump().includes("rt-import-panel"), "页面上不能出现令牌");

	panel.go("概览");
	panel.button("测试连接").click();
	await panel.settle();
	assert.equal(panel.hero().querySelector(".badge").textContent, "已就绪");
	assert.equal(panel.hero().querySelector(".reply").textContent, "订阅回答");
	const sent = up.requests[0];
	assert.equal(sent.headers.authorization, "Bearer at-import-panel");
	assert.equal(sent.body.model, "gpt-6-codex");
});

test("Siri 请求（订阅登录）：改调 Codex 订阅接口，回答按千问格式交给 Siri；画图工具调用照常工作", async t => {
	const png = fakePng(640, 480, 2000);
	const toolSse = [
		{ type: "response.output_text.delta", delta: "给你画一只" },
		{ type: "response.output_item.done", item: { type: "function_call", call_id: "call_1", name: "generate_image", arguments: JSON.stringify({ prompt: "a penguin", caption: "一只企鹅" }) } },
		{ type: "response.completed", response: { id: "r", output: [] } },
	]
		.map(item => `event: ${item.type}\ndata: ${JSON.stringify(item)}`)
		.join("\n\n");
	const chat = await startUpstream((req, res) => {
		res.writeHead(200, { "content-type": "text/event-stream" });
		res.end(`${(req.body?.tools ? toolSse : SSE_REPLY)}\n\n`);
	});
	const image = await startUpstream((req, res) => reply(res, { data: [{ b64_json: bytesToBase64(png) }] }));
	t.after(() => {
		chat.close();
		image.close();
	});
	fresh({ Provider: "openai", OpenAIAuth: "oauth", OpenAIOAuthModel: "gpt-6-codex" });
	surge.route = routeTo({ "https://chatgpt.com": chat.url });
	saveOAuth({ openai: { access_token: "at-siri", refresh_token: "rt-siri", expires_at: Date.now() + 3600_000, account_id: "acct-siri" } });
	setInput({ body: siriBody([{ type: "text", text: "嘿Siri你好" }]), argument: argString({ Provider: "openai", OpenAIAuth: "oauth", OpenAIOAuthModel: "gpt-6-codex" }) });
	surge.done.length = 0;
	await request();
	assert.equal(surge.done.length, 1);
	const out = surge.done[0];
	assert.equal(out.response.status, 200);
	const frames = parseFrames(out.response.body);
	assert.equal(joinDeltas(frames).json.content, "订阅回答");
	assert.equal(chat.requests[0].url, "/backend-api/codex/responses");
	assert.equal(chat.requests[0].headers.authorization, "Bearer at-siri");
	assert.equal(chat.requests[0].headers["chatgpt-account-id"], "acct-siri");
	assert.equal(JSON.parse(surge.store.get("SiriLLM")).ok, 1);

	// 带画图工具时：模型从 SSE 里调用 generate_image，再用 API 密钥去画图
	surge.route = routeTo({ "https://chatgpt.com": chat.url, "https://api.openai.com": image.url });
	const args = { Provider: "openai", OpenAIAuth: "oauth", OpenAIOAuthModel: "gpt-6-codex", ImageProvider: "openai", OpenAIKey: "sk-img" };
	setInput({ body: siriBody([{ type: "text", text: "嘿Siri让千问问画一只企鹅" }]), argument: argString(args) });
	surge.done.length = 0;
	await request();
	const drawn = parseFrames(surge.done[0].response.body);
	assert.equal(joinDeltas(drawn).json.content, "一只企鹅");
	assert.ok(drawn.some(frame => frame.event.endsWith("image_generator_call.completed")));
	assert.equal(chat.requests[1].body.tools[0].name, "generate_image");
	assert.equal(image.requests[0].url, "/v1/images/generations");
	assert.equal(image.requests[0].headers.authorization, "Bearer sk-img");
});

test("Siri 请求（订阅登录）：没登录时把原因显示在 Siri 的回答里，不访问外网", async () => {
	fresh({ Provider: "openai", OpenAIAuth: "oauth" });
	setInput({ body: siriBody([{ type: "text", text: "你好" }]), argument: argString({ Provider: "openai", OpenAIAuth: "oauth" }) });
	surge.done.length = 0;
	await request();
	const frames = parseFrames(surge.done[0].response.body);
	const content = joinDeltas(frames).json.content;
	assert.match(content, /^请求失败\n服务商：GPT · gpt-6-codex\n原因：还没有登录 ChatGPT 订阅账号，请到设置面板的「模型」页登录。/);
	assert.deepEqual(surge.blocked, []);
	assert.equal(JSON.parse(surge.store.get("SiriLLM")).fail, 1);
});
