import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { bytesToBase64 } from "../src/bytes.mjs";
import { DEFAULT_COMPOSE_PROMPT } from "../src/compose.mjs";
import { DEFAULT_VISION_PROMPT } from "../src/vision.mjs";
import { TIMEOUT, defaultSystemPrompt, resolveConfig } from "../src/config.mjs";
import { isEnabled } from "../src/features.mjs";
import { MAX_IMAGE_BYTES } from "../src/image.mjs";
import { loadArgs, readSettings } from "../src/settings.mjs";
import { readState } from "../src/state.mjs";
import { ACTION_NAMES, ApiError, buildView, handleApi } from "../src/web-api.mjs";
import { argString, fakePng, reply, startFakeProvider, startUpstream } from "./helpers.mjs";

/** 调一次面板接口；body 是对象时先转成 JSON 文本 */
const api = (action, body) => handleApi(action, body === undefined ? undefined : JSON.stringify(body));
/** 设置「模块参数」（相当于用户在 Surge 里填的） */
const moduleArgs = args => {
	globalThis.$argument = argString(args);
};
const fresh = args => {
	surge.reset();
	moduleArgs(args);
};

const rejects = (promise, status, pattern) =>
	assert.rejects(promise, error => {
		assert.ok(error instanceof ApiError, `应该是 ApiError：${error}`);
		assert.equal(error.status, status);
		assert.match(error.message, pattern);
		return true;
	});

test("state：值来自模块参数，密钥只给「有没有填」和遮住的样子（太短的连样子也不给）", async () => {
	fresh({ Provider: "deepseek", DeepSeekKey: "sk-ds-1234567890abcdef", GrokKey: "short", ImageProvider: "grok", Timeout: "45" });
	const view = await api("state");
	assert.equal(view.ok, true);
	assert.equal(view.values.Provider, "deepseek");
	assert.equal(view.values.ImageProvider, "grok");
	assert.equal(view.values.Timeout, "45");
	assert.equal(view.values.DeepSeekModel, "deepseek-flash", "模块参数没给的项显示默认值");
	assert.deepEqual(view.secrets.DeepSeekKey, { hint: "sk-d…cdef" });
	assert.deepEqual(view.secrets.GrokKey, { hint: "" });
	assert.equal(view.secrets.ClaudeKey, null);
	assert.ok(!("DeepSeekKey" in view.values), "密钥不在普通设置值里");
	assert.ok(!JSON.stringify(view).includes("1234567890abcdef"), "密钥不会出现在响应里");
	assert.ok(!JSON.stringify(view).includes('"short"'));
	assert.deepEqual(view.saved, []);
	assert.deepEqual(view.limits, { timeout: TIMEOUT, custom: 20 });
	assert.deepEqual(view.builtin, { plain: defaultSystemPrompt(false), draw: defaultSystemPrompt(true), compose: DEFAULT_COMPOSE_PROMPT, vision: DEFAULT_VISION_PROMPT });
	assert.equal(view.values.ComposePrompt, "", "创作提示词默认留空，用内置的");
	assert.notEqual(view.builtin.plain, view.builtin.draw);
});

test("state：服务商清单包含每家的默认模型、能不能画图、能不能查余额", async () => {
	fresh({});
	const { providers } = await api("state");
	assert.deepEqual(
		providers.map(item => item.id),
		["grok", "claude", "openai", "gemini", "deepseek", "relay"],
	);
	const by = id => providers.find(item => item.id === id);
	assert.deepEqual(by("grok"), { id: "grok", label: "Grok", arg: "Grok", model: "grok-4.7", relay: false, balance: false, image: { model: "grok-imagine-image-2.0" } });
	assert.equal(by("deepseek").balance, true);
	assert.equal(by("deepseek").image, null);
	assert.equal(by("claude").image, null);
	assert.equal(by("relay").relay, true);
	assert.equal(by("relay").model, "");
	assert.equal(by("relay").image.model, "");
});

test("state：别名和大小写规范成面板下拉里的写法；没有模块参数时有合理的默认", async () => {
	fresh({ Provider: "XAI", ImageProvider: "OpenAI", RelayFormat: "Claude" });
	const view = await api("state");
	assert.equal(view.values.Provider, "grok");
	assert.equal(view.values.ImageProvider, "openai");
	assert.equal(view.values.RelayFormat, "anthropic");

	surge.reset();
	globalThis.$argument = undefined;
	const empty = await api("state");
	assert.equal(empty.values.Provider, "grok");
	assert.equal(empty.values.RelayFormat, "openai");
	assert.equal(empty.values.Timeout, "60");
	assert.equal(empty.values.AccountText, "{model} · {balance}");
	assert.equal(empty.values.LogLevel, "WARN");
});

test("state：配置不完整时给出原因，原因里没有模块参数名的括号；账号名显示「未配置」", async () => {
	fresh({ Provider: "grok" });
	const view = await api("state");
	assert.equal(view.config.ok, false);
	assert.equal(view.config.error, "Grok 的密钥没填。");
	assert.equal(view.config.label, "Grok");
	assert.equal(view.status.accountName, "Grok · 未配置");
	assert.equal(view.status.balanceSupported, false);

	fresh({ Provider: "relay" });
	assert.equal((await api("state")).config.error, "中转地址没填，或不是以 http:// 或 https:// 开头。");
	fresh({ Provider: "relay", RelayURL: "https://a.com/v1" });
	assert.equal((await api("state")).config.error, "中转 的模型名称没填。");
});

test("state：绘图配置的问题单独说明，不受对话配置是否完整的影响", async () => {
	fresh({ Provider: "grok", ImageProvider: "openai" });
	let view = await api("state");
	assert.equal(view.config.ok, false);
	assert.deepEqual(view.config.image, { ok: false, error: "GPT 的密钥没填，画图要用它。" });

	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl", ImageProvider: "grok" });
	view = await api("state");
	assert.deepEqual(view.config.image, { ok: true, label: "Grok", model: "grok-imagine-image-2.0" });

	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl" });
	assert.equal((await api("state")).config.image, null);
});

test("state：状态里有最近一次测试的说明，和 Surge 面板用同一套写法；只对当时测的服务商和模型有效", async () => {
	fresh({ Provider: "relay", RelayURL: "http://127.0.0.1:1/v1", RelayModel: "m" });
	const T = new Date("2026-11-05T03:12:00").getTime();
	surge.store.set("SiriLLM", JSON.stringify({ ok: 3, fail: 1, test: { ok: false, t: T, ms: 800, provider: "relay", model: "m", error: "超时" } }));
	const { status } = await api("state");
	assert.equal(status.test, "失败 · 11-05 03:12 · 0.8 秒 · 超时");
	assert.equal(status.testOk, false);
	assert.deepEqual(Object.keys(status).sort(), ["accountName", "balance", "balanceSupported", "test", "testOk"], "请求和累计次数改由 stats / history 给，状态里不再重复");

	fresh({ Provider: "relay", RelayURL: "http://127.0.0.1:1/v1", RelayModel: "other-model" });
	surge.store.set("SiriLLM", JSON.stringify({ test: { ok: true, t: T, ms: 800, provider: "relay", model: "m" } }));
	const stale = (await api("state")).status;
	assert.equal(stale.test, "", "测试结果只对当时的服务商和模型有效");
	assert.equal(stale.testOk, null);
});

test("state：version 没打包时是空字符串（面板显示「开发版」）；打包后由 esbuild 换成 package.json 里的版本号", async () => {
	fresh({});
	assert.equal((await api("state")).version, "");
});

test("save：写入后立刻生效；多次保存合并；返回最新的面板信息；已保存的密钥不会被返回", async () => {
	fresh({ Provider: "grok", GrokKey: "module-grok-key-123456" });
	let view = await api("save", { set: { Provider: "claude", ClaudeKey: "sk-ant-secret-0123456789", ClaudeModel: "claude-opus-5-5", SystemPrompt: '你是"小助手"\n回答要短' } });
	assert.equal(view.ok, true);
	assert.equal(view.values.Provider, "claude");
	assert.equal(view.values.ClaudeModel, "claude-opus-5-5");
	assert.equal(view.values.SystemPrompt, '你是"小助手"\n回答要短');
	assert.deepEqual(view.secrets.ClaudeKey, { hint: "sk-a…6789" });
	assert.equal(view.config.ok, true);
	assert.equal(view.config.model, "claude-opus-5-5");
	assert.deepEqual([...view.saved].sort(), ["ClaudeKey", "ClaudeModel", "Provider", "SystemPrompt"]);
	assert.ok(!JSON.stringify(view).includes("sk-ant-secret"));
	assert.ok(!JSON.stringify(view).includes("module-grok-key"));

	view = await api("save", { set: { Timeout: "90" } });
	assert.equal(view.values.Timeout, "90");
	assert.equal(view.values.Provider, "claude", "之前保存的还在");
	assert.equal(view.saved.length, 5);
	assert.equal(readSettings().ClaudeKey, "sk-ant-secret-0123456789", "密钥存下来了，只是不会发回面板");
});

test("save：校验时整批拒绝，一项都不保存；错误说明列出每一项", async () => {
	fresh({ Provider: "grok" });
	await api("save", { set: { GrokModel: "grok-3" } });
	await rejects(api("save", { set: { GrokModel: "grok-4", Timeout: "5", GrokKey: "有 空格", Nope: "x" } }), 400, /最多等待的秒数要填 10 到 110[\s\S]*Grok 的密钥里有空格或中文[\s\S]*不认识的设置项：Nope/);
	assert.deepEqual(readSettings(), { GrokModel: "grok-3" }, "已有的保存不受影响");
	await rejects(api("save", { set: "oops" }), 400, /提交的内容格式不对/);
	await rejects(api("save", { set: ["a"] }), 400, /提交的内容格式不对/);
});

test("save：remove 删掉保存项，这一项重新用模块参数；remove 不是数组或含未知名称时拒绝", async () => {
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl", GrokModel: "module-model" });
	await api("save", { set: { GrokModel: "panel-model", Timeout: "80" } });
	assert.equal((await api("state")).values.GrokModel, "panel-model");
	const view = await api("save", { remove: ["GrokModel"] });
	assert.equal(view.values.GrokModel, "module-model");
	assert.equal(view.values.Timeout, "80");
	assert.deepEqual(view.saved, ["Timeout"]);
	await rejects(api("save", { remove: ["Nope"] }), 400, /要恢复的设置项不对/);
	await rejects(api("save", { remove: "GrokModel" }), 400, /要恢复的设置项不对/);
	await rejects(api("save", { remove: ["toString"] }), 400, /要恢复的设置项不对/);
	assert.deepEqual(readSettings(), { Timeout: "80" });
});

test("save：保存的空字符串盖住模块参数（关掉绘图、改回内置提示词）；密钥保存空字符串就是清除", async () => {
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl", ImageProvider: "grok", SystemPrompt: "模块提示词" });
	assert.equal((await api("state")).config.image.ok, true);
	const view = await api("save", { set: { ImageProvider: "", SystemPrompt: "", GrokKey: "" } });
	assert.equal(view.values.ImageProvider, "");
	assert.equal(view.config.image, null);
	assert.equal(view.values.SystemPrompt, "");
	assert.equal(view.secrets.GrokKey, null);
	assert.equal(view.config.ok, false);
	assert.equal(view.config.error, "Grok 的密钥没填。");
});

test("save：保存时把值整理成规范写法（别名、补 /v1、去 Bearer）", async () => {
	fresh({});
	await api("save", { set: { Provider: "xai", RelayURL: " https://example.com ", RelayFormat: "Claude", GrokKey: "Bearer xai-abcdefghijkl" } });
	assert.deepEqual(readSettings(), { Provider: "grok", RelayURL: "https://example.com/v1", RelayFormat: "anthropic", GrokKey: "xai-abcdefghijkl" });
});

/** 一个假的 OpenAI 兼容服务，记录收到的对话请求 */
async function chatServer(t, content = "pong 的回答") {
	const up = await startFakeProvider({ chat: () => ({ body: { choices: [{ message: { content } }] } }) });
	t.after(() => up.close());
	return up;
}

test("test：用草稿里的设置问一句，不保存；带上系统提示词和当前时间；结果记下来（保存同样的设置后能看到）", async t => {
	const up = await chatServer(t, "你好，我是测试里的模型。");
	fresh({ Provider: "grok" });
	const draft = { Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "draft-model", RelayKey: "draft-key", SystemPrompt: "你是测试助手" };
	const result = await api("test", { values: draft, prompt: "你好吗" });
	assert.equal(result.ok, true);
	assert.equal(result.label, "中转");
	assert.equal(result.model, "draft-model");
	assert.equal(result.reply, "你好，我是测试里的模型。");
	assert.ok(result.ms >= 0 && result.ms < 5000);

	const sent = up.requests[0];
	assert.equal(sent.headers.authorization, "Bearer draft-key");
	assert.equal(sent.body.model, "draft-model");
	assert.ok(sent.body.messages[0].content.startsWith("你是测试助手\n\n当前时间："), "系统提示词后面附着当前时间");
	assert.deepEqual(sent.body.messages[1], { role: "user", content: "你好吗" });
	assert.deepEqual(readSettings(), {}, "测试不会保存草稿");

	assert.equal((await api("state")).status.test, "", "保存的配置和测的不一样，不显示这次测试");
	await api("save", { set: draft });
	const { status } = await api("state");
	assert.match(status.test, /^成功 · \d\d-\d\d \d\d:\d\d · \d+\.\d 秒$/);
	assert.equal(status.testOk, true);
	assert.ok(!JSON.stringify(readState()).includes("你好，我是测试里的模型"), "模型的回答不存进状态");
});

test("test：不写问题就问「只回复：pong」；问题太长会截断；只有空白也当没写", async t => {
	const up = await chatServer(t);
	fresh({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m" });
	await api("test", {});
	await api("test", { prompt: "   " });
	await api("test", { prompt: "长".repeat(5000) });
	const asked = up.requests.map(request => request.body.messages.at(-1).content);
	assert.equal(asked[0], "只回复：pong");
	assert.equal(asked[1], "只回复：pong");
	assert.equal(asked[2].length, 2000);
});

test("test：模型出错时返回原因并记为失败；配置不完整时不发请求；草稿不合规矩时 400", async t => {
	const up = await startFakeProvider({ chat: () => ({ status: 401, body: { error: { message: "密钥无效" } } }) });
	t.after(() => up.close());
	fresh({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m" });
	const failed = await api("test", {});
	assert.equal(failed.ok, false);
	assert.match(failed.error, /上游返回 401：密钥无效/);
	assert.equal(failed.model, "m");
	assert.equal(up.requests.length, 1);
	assert.equal((await api("state")).status.testOk, false);
	assert.match((await api("state")).status.test, /^失败 · .* · 上游返回 401：密钥无效$/);

	fresh({ Provider: "grok" });
	const incomplete = await api("test", {});
	assert.deepEqual(incomplete, { ok: false, error: "Grok 的密钥没填。" });
	assert.equal(surge.calls.length, 0);

	await rejects(api("test", { values: { Timeout: "1" } }), 400, /最多等待的秒数/);
	await rejects(api("test", { values: "oops" }), 400, /提交的内容格式不对/);
});

test("test：测试的等待时间不超过 50 秒（浏览器等不过一分钟），也不超过设置里的最多等待", async t => {
	const up = await chatServer(t);
	fresh({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m", Timeout: "110" });
	await api("test", {});
	assert.equal(surge.calls[0].timeout, 50);
	surge.reset();
	moduleArgs({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m", Timeout: "20" });
	await api("test", {});
	assert.equal(surge.calls[0].timeout, 20);
});

/** 一个假服务：模型列表、余额等放在 other 里 */
async function listServer(t, ids, status = 200) {
	const up = await startFakeProvider({ other: () => (status === 200 ? { body: { data: ids.map(id => ({ id })) } } : { status, body: { error: { message: "没有权限" } } }) });
	t.after(() => up.close());
	return up;
}

test("models：用草稿里的地址和密钥列出模型（去重排序）；自建中转还没填模型名也能列", async t => {
	const up = await listServer(t, ["gpt-b", "models/gpt-a", "gpt-b"]);
	fresh({ Provider: "grok" });
	const result = await api("models", { values: { Provider: "relay", RelayURL: `${up.url}/v1`, RelayKey: "list-key" }, target: "chat" });
	assert.deepEqual(result, { ok: true, models: ["gpt-a", "gpt-b"], hidden: [] });
	assert.equal(up.requests[0].url, "/v1/models");
	assert.equal(up.requests[0].headers.authorization, "Bearer list-key");
	assert.equal(surge.calls[0].timeout, 15);
	assert.deepEqual(readSettings(), {});
});

test("models：Claude 格式的中转用 x-api-key；官方服务商缺密钥时说清楚，不发请求", async t => {
	const up = await listServer(t, ["claude-x"]);
	fresh({});
	const result = await api("models", { values: { Provider: "relay", RelayURL: `${up.url}/v1`, RelayFormat: "anthropic", RelayKey: "k", RelayModel: "m" } });
	assert.deepEqual(result.models, ["claude-x"]);
	assert.equal(up.requests[0].url, "/v1/models?limit=1000");
	assert.equal(up.requests[0].headers["x-api-key"], "k");

	surge.reset();
	const missing = await api("models", { values: { Provider: "claude" } });
	assert.deepEqual(missing, { ok: false, error: "Claude 的密钥没填。" });
	assert.equal(surge.calls.length, 0);
});

test("models：给绘图列模型时用绘图服务商的地址和密钥（OpenAI 写法），绘图模型名没填也能列；没选绘图服务商时说明", async t => {
	const up = await listServer(t, ["img-2", "img-1"]);
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl" });
	const result = await api("models", { target: "image", values: { ImageProvider: "relay", RelayURL: `${up.url}/v1`, RelayKey: "img-key" } });
	assert.deepEqual(result.models, ["img-1", "img-2"]);
	assert.equal(up.requests[0].headers.authorization, "Bearer img-key");

	assert.deepEqual(await api("models", { target: "image" }), { ok: false, error: "还没有选绘图的服务商。" });
	assert.deepEqual(await api("models", { target: "image", values: { ImageProvider: "openai" } }), { ok: false, error: "GPT 的密钥没填，画图要用它。" });
});

test("models：上游报错时返回原因；策略来自草稿", async t => {
	const up = await listServer(t, [], 403);
	fresh({});
	const result = await api("models", { values: { Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m", Policy: "MyProxy" } });
	assert.equal(result.ok, false);
	assert.match(result.error, /上游返回 403：没有权限/);
	assert.equal(surge.calls[0].policy, "MyProxy");
});

/** 一个假的画图服务 */
async function imageServer(t, bytes) {
	const up = await startFakeProvider({ image: () => ({ body: { data: [{ b64_json: bytesToBase64(bytes) }] } }) });
	t.after(() => up.close());
	return up;
}
const imageDraft = up => ({ ImageProvider: "relay", ImageModel: "img-model", RelayURL: `${up.url}/v1`, RelayKey: "k" });

test("draw：用草稿画一张图，返回图片内容、格式、尺寸、大小；请求里是你写的描述；不保存", async t => {
	const png = fakePng(640, 480, 2000);
	const up = await imageServer(t, png);
	fresh({ Provider: "grok" });
	const result = await api("draw", { values: imageDraft(up), prompt: "a red fox" });
	assert.equal(result.ok, true);
	assert.deepEqual([result.label, result.model, result.mime, result.width, result.height, result.size], ["中转", "img-model", "image/png", 640, 480, png.length]);
	assert.equal(result.b64, bytesToBase64(png));
	assert.equal(up.requests[0].body.prompt, "a red fox");
	assert.equal(up.requests[0].body.model, "img-model");
	assert.equal(up.requests[0].headers.authorization, "Bearer k");
	assert.deepEqual(readSettings(), {});
	assert.equal(readState().images, undefined, "测试画的图不占用 Siri 的本地图片存储");
});

test("draw：不写描述就画小企鹅；等待时间固定不超过 55 秒；对话配置不完整也能测绘图", async t => {
	const up = await imageServer(t, fakePng(64, 64));
	fresh({ Provider: "claude" });
	await api("draw", { values: imageDraft(up) });
	assert.match(up.requests[0].body.prompt, /baby penguin/);
	assert.equal(surge.calls[0].timeout, 55);
});

test("draw：图片太大、格式认不出、上游报错、没选绘图服务商、绘图配置有问题，都说清楚原因", async t => {
	fresh({ Provider: "grok" });
	const huge = await imageServer(t, fakePng(64, 64, MAX_IMAGE_BYTES));
	const tooBig = await api("draw", { values: imageDraft(huge) });
	assert.equal(tooBig.ok, false);
	assert.match(tooBig.error, /图片太大（9\.1 MB）/);
	assert.equal(tooBig.model, "img-model");

	const junk = await imageServer(t, Uint8Array.from([1, 2, 3, 4, 5]));
	assert.match((await api("draw", { values: imageDraft(junk) })).error, /图片格式不支持/);

	const broken = await startFakeProvider({ image: () => ({ status: 500, body: { error: { message: "画图服务挂了" } } }) });
	t.after(() => broken.close());
	assert.match((await api("draw", { values: imageDraft(broken) })).error, /上游返回 500：画图服务挂了/);

	assert.deepEqual(await api("draw", {}), { ok: false, error: "还没有选绘图的服务商。" });
	assert.deepEqual(await api("draw", { values: { ImageProvider: "grok" } }), { ok: false, error: "Grok 的密钥没填，画图要用它。" });
	await rejects(api("draw", { values: { ImageProvider: "claude" } }), 400, /绘图只支持/);
});

test("balance：重新查余额（忽略缓存）并给出新的账号名；不能查余额的服务商返回 null", async t => {
	let amount = "88.80";
	const up = await startFakeProvider({ other: () => ({ body: { is_available: true, balance_infos: [{ currency: "CNY", total_balance: amount }] } }) });
	t.after(() => up.close());
	fresh({ Provider: "deepseek", DeepSeekKey: "sk-ds-1234567890abcdef" });
	surge.route = url => url.replace("https://api.deepseek.com", up.url);

	assert.deepEqual(await api("balance"), { ok: true, balance: "¥88.80", accountName: "deepseek-flash · ¥88.80" });
	assert.equal((await api("state")).status.balance, "¥88.80", "state 只读缓存，不发请求");
	assert.equal(up.requests.length, 1);
	amount = "66.00";
	assert.deepEqual(await api("balance"), { ok: true, balance: "¥66.00", accountName: "deepseek-flash · ¥66.00" });
	assert.equal(up.requests.length, 2, "每次都重新查");
	surge.route = url => url;

	fresh({ Provider: "claude", ClaudeKey: "sk-ant-abcdefghijk" });
	assert.deepEqual(await api("balance"), { ok: true, balance: null });
	fresh({ Provider: "grok" });
	assert.deepEqual(await api("balance"), { ok: true, balance: null });
	assert.equal(surge.calls.length, 0);
});

test("reset 清掉面板里保存的全部设置，改回用模块参数；clear-stats 只清统计，不动设置", async () => {
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl" });
	await api("save", { set: { Provider: "claude", ClaudeKey: "sk-ant-abcdefghijk" } });
	surge.store.set("SiriLLM", JSON.stringify({ ok: 2, fail: 1, last: { ok: true, kind: "text", t: 1, ms: 1, chars: 1 }, balance: { id: "x", text: "¥1.00", t: 1 }, images: ["a"] }));

	let view = await api("clear-stats");
	assert.deepEqual(view.stats, { ok: 0, fail: 0, passed: 0, total: 0, rate: null, average: "" });
	assert.deepEqual(view.history, []);
	assert.equal(view.values.Provider, "claude", "设置还在");
	const state = readState();
	assert.deepEqual([state.ok, state.fail, state.last, state.test], [0, 0, undefined, undefined]);
	assert.deepEqual(state.balance, { id: "x", text: "¥1.00", t: 1 }, "余额缓存和图片不动");
	assert.deepEqual(state.images, ["a"]);

	view = await api("reset");
	assert.equal(view.values.Provider, "grok");
	assert.deepEqual(view.saved, []);
	assert.deepEqual(readSettings(), {});
});

test("handleApi：不存在的操作 404；请求体不是 JSON / 不是对象时 400；空请求体当作空对象", async () => {
	fresh({});
	await rejects(api("nope"), 404, /没有这个操作/);
	await rejects(handleApi("toString", "{}"), 404, /没有这个操作/);
	await rejects(handleApi("__proto__", "{}"), 404, /没有这个操作/);
	await rejects(handleApi("state", "{oops"), 400, /不是 JSON/);
	await rejects(handleApi("state", "[]"), 400, /格式不对/);
	await rejects(handleApi("state", "null"), 400, /格式不对/);
	await rejects(handleApi("state", '"text"'), 400, /格式不对/);
	assert.equal((await handleApi("state", "")).ok, true);
	assert.equal((await handleApi("state", undefined)).ok, true);
	assert.deepEqual(ACTION_NAMES, ["state", "save", "test", "models", "draw", "balance", "oauth-start", "oauth-exchange", "oauth-import", "oauth-logout", "reset", "clear-stats"]);
});

test("密钥只进不出：不管调哪个接口、成功还是失败，响应里都不会出现已保存或刚提交的密钥", async t => {
	const secret = "sk-TOP-SECRET-0123456789abcdef";
	const up = await startFakeProvider({
		chat: () => ({ status: 401, body: { error: { message: "密钥无效" } } }),
		image: () => ({ body: { data: [{ b64_json: bytesToBase64(fakePng(32, 32)) }] } }),
		other: () => ({ body: { data: [{ id: "m1" }] } }),
	});
	t.after(() => up.close());
	fresh({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m", RelayKey: secret, ImageProvider: "relay", ImageModel: "i" });
	const responses = [
		await api("state"),
		await api("save", { set: { RelayKey: `${secret}-new`, Timeout: "70" } }),
		await api("test", { prompt: "hi" }),
		await api("test", { values: { RelayKey: `${secret}-draft` } }),
		await api("models", { values: { RelayKey: `${secret}-draft2` } }),
		await api("models", { target: "image" }),
		await api("draw", {}),
		await api("balance"),
		await api("clear-stats"),
		buildView(),
		await api("save", { set: { RelayKey: "k".repeat(401) } }).catch(error => ({ error: error.message })),
		await api("save", { set: { RelayKey: `${secret} 带空格` } }).catch(error => ({ error: error.message })),
		await api("reset"),
	];
	const text = JSON.stringify(responses);
	assert.ok(text.length > 1000);
	assert.ok(!text.includes("TOP-SECRET"), "响应里出现了密钥");
	assert.ok(!text.includes("0123456789abcdef"), "响应里出现了密钥的一部分");
});

test("save：创作提示词保存后立刻生效，保存空字符串就是改回内置的（盖住模块参数里填的）", async () => {
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl", ComposePrompt: "模块里的创作提示词" });
	assert.equal((await api("state")).values.ComposePrompt, "模块里的创作提示词");
	assert.equal(resolveConfig(loadArgs()).composePrompt, "模块里的创作提示词");

	let view = await api("save", { set: { ComposePrompt: "面板里的\"创作\"提示词\n第二行" } });
	assert.equal(view.values.ComposePrompt, "面板里的\"创作\"提示词\n第二行");
	assert.equal(resolveConfig(loadArgs()).composePrompt, "面板里的\"创作\"提示词\n第二行");
	assert.deepEqual(view.saved, ["ComposePrompt"]);

	view = await api("save", { set: { ComposePrompt: "" } });
	assert.equal(view.values.ComposePrompt, "");
	assert.equal(resolveConfig(loadArgs()).composePrompt, DEFAULT_COMPOSE_PROMPT);

	view = await api("save", { remove: ["ComposePrompt"] });
	assert.equal(view.values.ComposePrompt, "模块里的创作提示词", "删掉保存项后又用模块参数");
	await rejects(api("save", { set: { ComposePrompt: "x".repeat(8001) } }), 400, /创作提示词太长了/);
});

test("state：接管项清单（名字、说明、识别依据、开没开）；开关的值统一成 1 / 0；没填、填错都是打开", async () => {
	fresh({ Provider: "grok", EnableCompose: "0", EnableChat: "乱写" });
	const view = await api("state");
	assert.deepEqual(
		view.features.map(item => [item.id, item.enabled]),
		[
			["vision", true],
			["compose", false],
			["chat", true],
			["account", true],
		],
	);
	assert.deepEqual([view.values.EnableChat, view.values.EnableCompose, view.values.EnableVision, view.values.EnableAccount], ["1", "0", "1", "1"]);
	assert.equal(view.features[0].basis, "请求的 User-Agent 以 VisualIntelligence 开头");
	assert.equal(view.features[0].on, "打开：由你设置的模型识图并说明。这个模型必须能识图。");
	for (const item of view.features) assert.ok(!(item.arg in view.secrets), "开关不是密钥");
	assert.equal(view.values.VisionPrompt, "");
});

test("save：保存开关后立刻生效（面板里关掉的，请求脚本就放行）；「关」也认，存成 0；乱填拒绝，一项都不保存", async () => {
	fresh({});
	let view = await api("save", { set: { EnableVision: "关", EnableAccount: "off" } });
	assert.deepEqual(readSettings(), { EnableVision: "0", EnableAccount: "0" });
	assert.equal(view.features.find(item => item.id === "vision").enabled, false);
	assert.equal(isEnabled(loadArgs(), "vision"), false);
	assert.equal(isEnabled(loadArgs(), "chat"), true);
	await rejects(api("save", { set: { EnableChat: "maybe", Timeout: "70" } }), 400, /开关只能填 1/);
	assert.deepEqual(readSettings(), { EnableVision: "0", EnableAccount: "0" }, "整批拒绝，Timeout 也没存");

	view = await api("save", { set: { EnableVision: "打开" } });
	assert.equal(view.values.EnableVision, "1");
	assert.equal(isEnabled(loadArgs(), "vision"), true);
	view = await api("save", { remove: ["EnableAccount"] });
	assert.equal(view.features.find(item => item.id === "account").enabled, true, "删掉保存项后又用模块参数（默认打开）");
});

test("save：面板里的开关盖住模块参数：模块参数关着，面板里能打开", async () => {
	fresh({ EnableChat: "0" });
	assert.equal((await api("state")).features.find(item => item.id === "chat").enabled, false);
	const view = await api("save", { set: { EnableChat: "1" } });
	assert.equal(view.features.find(item => item.id === "chat").enabled, true);
});

test("save：视觉智能提示词保存后立刻生效，空字符串表示改回内置的", async () => {
	fresh({ VisionPrompt: "模块里的识图提示词" });
	assert.equal(resolveConfig({ ...loadArgs(), Provider: "grok", GrokKey: "k" }).visionPrompt, "模块里的识图提示词");
	let view = await api("save", { set: { VisionPrompt: "面板里的\"识图\"提示词\n第二行" } });
	assert.equal(view.values.VisionPrompt, "面板里的\"识图\"提示词\n第二行");
	view = await api("save", { set: { VisionPrompt: "" } });
	assert.equal(resolveConfig({ ...loadArgs(), Provider: "grok", GrokKey: "k" }).visionPrompt, DEFAULT_VISION_PROMPT);
	await rejects(api("save", { set: { VisionPrompt: "x".repeat(8001) } }), 400, /视觉智能提示词太长了/);
});

test("state：统计和请求记录——成功率、放行次数、平均耗时（只算成功的）、最近的记录（整理成面板要的样子）", async () => {
	fresh({ Provider: "relay", RelayURL: "http://127.0.0.1:1/v1", RelayModel: "m" });
	const T = new Date("2026-11-05T03:12:00").getTime();
	surge.store.set(
		"SiriLLM",
		JSON.stringify({
			ok: 3,
			fail: 1,
			passed: 2,
			history: [
				{ t: T, ok: true, kind: "text", feature: "compose", ms: 2000, chars: 80, label: "中转", model: "m" },
				{ t: T - 1000, pass: true, feature: "vision" },
				{ t: T - 2000, ok: false, kind: "text", feature: "chat", ms: 500, chars: 30, error: "超时", label: "中转", model: "m" },
				{ t: T - 3000, ok: true, kind: "image", chars: 5, ms: 4000 },
			],
		}),
	);
	const view = await api("state");
	assert.deepEqual(view.stats, { ok: 3, fail: 1, passed: 2, total: 4, rate: 75, average: "3.0 秒" });
	assert.deepEqual(
		view.history.map(entry => [entry.feature, entry.pass, entry.ok, entry.kind]),
		[
			["compose", false, true, "text"],
			["vision", true, false, "text"],
			["chat", false, false, "text"],
			["chat", false, true, "image"],
		],
	);
	assert.deepEqual(view.history[0], { when: "11-05 03:12", feature: "compose", pass: false, ok: true, kind: "text", seconds: "2.0 秒", chars: 80, label: "中转", model: "m", error: "" });
	assert.deepEqual(view.history[1], { when: "11-05 03:11", feature: "vision", pass: true, ok: false, kind: "text", seconds: "", chars: 0, label: "", model: "", error: "" });
	assert.equal(view.history[2].error, "超时");
	assert.equal(view.history[3].feature, "chat", "没记功能的老记录当作 Siri 对话");
});

test("state：一条请求都没有时，成功率是 null，平均耗时是空，请求记录是空数组", async () => {
	fresh({});
	const view = await api("state");
	assert.deepEqual(view.stats, { ok: 0, fail: 0, passed: 0, total: 0, rate: null, average: "" });
	assert.deepEqual(view.history, []);
	surge.store.set("SiriLLM", JSON.stringify({ ok: 0, fail: 2, history: "坏掉的" }));
	const bad = await api("state");
	assert.deepEqual([bad.stats.rate, bad.history], [0, []], "记录坏了也不报错；全失败时成功率是 0");
});

test("clear-stats：连放行次数和请求记录也一起清掉", async () => {
	fresh({});
	surge.store.set("SiriLLM", JSON.stringify({ ok: 2, fail: 1, passed: 4, history: [{ t: 1, ok: true, kind: "text", ms: 1, chars: 1 }, { t: 2, pass: true, feature: "chat" }] }));
	const view = await api("clear-stats");
	assert.deepEqual([view.stats.passed, view.stats.total, view.history.length], [0, 0, 0]);
});
