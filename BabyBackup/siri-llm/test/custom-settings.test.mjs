import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { IMAGE_PROVIDERS, resolveConfig, resolveImageConfig } from "../src/config.mjs";
import { USER_AGENT } from "../src/constants.mjs";
import { TEMPLATES } from "../src/custom.mjs";
import { buildImageRequest } from "../src/image.mjs";
import { bytesToBase64 } from "../src/bytes.mjs";
import { clearSettings, loadArgs, readSettings, saveSettings } from "../src/settings.mjs";
import { SETTING_NAMES, isSettingName, normalizeValues } from "../src/settings-rules.mjs";
import { ApiError, handleApi } from "../src/web-api.mjs";
import { argString, fakePng, startFakeProvider } from "./helpers.mjs";

const ID = "ab12cd";
const C = (field, id = ID) => `Custom_${id}_${field}`;
/** 一份自定义服务商的设置（可以覆盖其中几项），连同编号清单 */
const draft = (fields = {}, id = ID) => ({
	CustomIds: id,
	[C("Name", id)]: "我的中转",
	[C("Format", id)]: "openai",
	[C("URL", id)]: "https://r.test/v1",
	[C("Model", id)]: "m1",
	...Object.fromEntries(Object.entries(fields).map(([field, value]) => [C(field, id), value])),
});
const fresh = (args = {}) => {
	surge.reset();
	globalThis.$argument = argString(args);
};
const api = (action, body) => handleApi(action, body === undefined ? undefined : JSON.stringify(body));
const check = (name, raw) => {
	const { values, errors } = normalizeValues({ [name]: raw });
	return errors.length ? { error: errors[0].error } : { value: values[name] };
};

// ---------- 配置和绘图配置 ----------

test("resolveConfig：Provider 填 custom:<编号> 就用那一份自定义服务商；其余（超时、提示词、画图、账号名）和内置的一样", () => {
	const cfg = resolveConfig({ Provider: `custom:${ID}`, ...draft({ Key: "sk-1", Format: "responses" }), MaxTokens: "300", Timeout: "40", Policy: "我的节点" });
	assert.equal(cfg.ok, true);
	assert.deepEqual([cfg.provider, cfg.label, cfg.format, cfg.baseURL, cfg.key, cfg.model], [`custom:${ID}`, "我的中转", "responses", "https://r.test/v1", "sk-1", "m1"]);
	assert.deepEqual([cfg.maxTokens, cfg.timeout, cfg.policy, cfg.accountText], [300, 40, "我的节点", "{model} · {balance}"]);
	assert.equal(cfg.image, null);
	assert.match(cfg.system, /Siri 背后的智能助手/);
});

test("resolveConfig：自定义服务商没配好或已经删掉，给出原因，面板和 Siri 里都能显示", () => {
	const gone = resolveConfig({ Provider: `custom:${ID}` });
	assert.deepEqual([gone.ok, gone.provider, gone.label], [false, `custom:${ID}`, "自定义服务商"]);
	assert.match(gone.error, /找不到这个自定义服务商，可能已经删掉了/);
	assert.match(resolveConfig({ Provider: `custom:${ID}`, ...draft({ URL: "" }) }).error, /我的中转 的地址没填/);
	assert.match(resolveConfig({ Provider: `custom:${ID}`, ...draft({ Model: "" }) }).error, /我的中转 的模型名称没填/);
	assert.match(resolveConfig({ Provider: "custom:zzzzzz", ...draft() }).error, /找不到这个自定义服务商/, "编号清单里没有这个编号");
	assert.equal(resolveConfig({ Provider: "custom:" }).error, `Provider 填得不对（custom:）。可以填：grok、claude、openai、gemini、deepseek、relay`, "编号不合规矩，当作填错了");
});

test("resolveConfig：内置服务商的配置里多了 thirdParty（只有中转是 true），没有自定义服务商才有的 userAgent、headers、apiVersion；body 只有预设带参数的才有", () => {
	const grok = resolveConfig({ GrokKey: "k" });
	assert.equal(grok.thirdParty, false);
	for (const field of ["userAgent", "headers", "apiVersion"]) assert.equal(field in grok, false, field);
	assert.equal("body" in resolveConfig({ Provider: "claude", ClaudeKey: "k" }), false);
	assert.equal(resolveConfig({ Provider: "relay", RelayURL: "https://r.test", RelayModel: "m" }).thirdParty, true);
});

test("resolveImageConfig：自定义服务商也能画图（OpenAI 兼容或 Responses 格式），模型名取 ImageModel，地址、密钥、User-Agent、请求头用它自己的", () => {
	for (const format of ["openai", "responses"]) {
		const image = resolveImageConfig({ ImageProvider: `custom:${ID}`, ImageModel: "img-1", ...draft({ Key: "sk-1", Format: format, UserAgent: "UA/1", Headers: "X-A: 1" }) });
		assert.deepEqual(image, { ok: true, provider: `custom:${ID}`, label: "我的中转", baseURL: "https://r.test/v1", key: "sk-1", model: "img-1", extra: {}, userAgent: "UA/1", headers: { "X-A": "1" } }, format);
	}
	const plain = resolveImageConfig({ ImageProvider: `custom:${ID}`, ImageModel: "img-1", ...draft() });
	assert.equal("userAgent" in plain, false);
	assert.equal("headers" in plain, false);

	const request = buildImageRequest(resolveImageConfig({ ImageProvider: `custom:${ID}`, ImageModel: "img-1", ...draft({ Key: "sk-1", UserAgent: "UA/1", Headers: "X-A: 1\nAuthorization: Bearer own" }) }), "一只猫");
	assert.equal(request.url, "https://r.test/v1/images/generations");
	assert.equal(request.headers["User-Agent"], "UA/1");
	assert.equal(request.headers["X-A"], "1");
	assert.equal(request.headers.Authorization, "Bearer own", "额外请求头里写的认证头优先");
	assert.equal(buildImageRequest(resolveImageConfig({ ImageProvider: "grok", GrokKey: "k" }), "x").headers["User-Agent"], USER_AGENT);
});

test("resolveImageConfig：自定义服务商指到 Google 时画图走原生 :generateContent，Imagen 模型直接说明已下线", () => {
	const URL = "https://generativelanguage.googleapis.com/v1beta/openai";
	const image = resolveImageConfig({ ImageProvider: `custom:${ID}`, ImageModel: "gemini-nano-banana-3", ...draft({ URL, Key: "AIza-1" }) });
	assert.equal(image.ok, true);
	const request = buildImageRequest(image, "一只猫");
	assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent");
	assert.equal(request.headers["x-goog-api-key"], "AIza-1");
	assert.match(resolveImageConfig({ ImageProvider: `custom:${ID}`, ImageModel: "imagen-4.0-generate-001", ...draft({ URL, Key: "AIza-1" }) }).error, /Imagen 系列已经从 Gemini API 下线，请把绘图模型（ImageModel）改成 gemini-nano-banana-3。/);
});

test("resolveImageConfig：Claude 格式和 Azure 的不能画图；没填 ImageModel、地址、已经删掉的都说明原因", () => {
	for (const format of ["anthropic", "azure"]) assert.match(resolveImageConfig({ ImageProvider: `custom:${ID}`, ImageModel: "i", ...draft({ Format: format }) }).error, /我的中转 的接口格式不能画图，画图要选 OpenAI 兼容或 OpenAI Responses 格式的服务商/, format);
	assert.match(resolveImageConfig({ ImageProvider: `custom:${ID}`, ...draft() }).error, /画图的模型名称（ImageModel）没填/);
	assert.match(resolveImageConfig({ ImageProvider: `custom:${ID}`, ImageModel: "i", ...draft({ URL: "" }) }).error, /我的中转 的地址没填/);
	assert.match(resolveImageConfig({ ImageProvider: `custom:${ID}`, ImageModel: "i" }).error, /画图用的自定义服务商找不到了/);
	assert.match(resolveImageConfig({ ImageProvider: "nope" }).error, /ImageProvider 填得不对（nope）。可以填：grok、openai、gemini、relay/);
	assert.deepEqual(IMAGE_PROVIDERS, ["grok", "openai", "gemini", "relay"], "内置的能画图的几家没变");
});

// ---------- 设置的校验规则 ----------

test("CustomIds：整理成小写、去重、逗号隔开；编号不对、超过 20 个、空值", () => {
	assert.deepEqual(check("CustomIds", " AB12CD,ab12cd , x9y8z7 "), { value: "ab12cd,x9y8z7" });
	assert.deepEqual(check("CustomIds", ""), { value: "" });
	assert.deepEqual(check("CustomIds", ",,"), { value: "" });
	assert.deepEqual(check("CustomIds", "ab12cd,bad!"), { error: "自定义服务商的编号不对：bad!" });
	assert.deepEqual(check("CustomIds", "ab"), { error: "自定义服务商的编号不对：ab" });
	const many = Array.from({ length: 21 }, (_, index) => `id${String(index).padStart(3, "0")}`).join(",");
	assert.deepEqual(check("CustomIds", many), { error: "最多添加 20 个自定义服务商。" });
	assert.equal(check("CustomIds", many.split(",").slice(0, 20).join(",")).value.split(",").length, 20);
});

test("自定义服务商的各项设置：名称、格式、地址、密钥、模型、识图、User-Agent、长度字段的规则", () => {
	assert.deepEqual(check(C("Name"), "  甲  "), { value: "甲" });
	assert.match(check(C("Name"), "x".repeat(31)).error, /服务商名称太长了，最多 30 个字/);
	assert.match(check(C("Name"), "第一行\n第二行").error, /服务商名称里不能有换行或特殊字符/);
	assert.deepEqual(check(C("Format"), " Azure "), { value: "azure" });
	assert.deepEqual(check(C("Format"), ""), { value: "" });
	assert.match(check(C("Format"), "gemini").error, /接口格式只能选：OpenAI 兼容、OpenAI Responses、Claude 格式、Azure OpenAI/);
	assert.deepEqual(check(C("URL"), " https://a.test/v1 "), { value: "https://a.test/v1" });
	assert.deepEqual(check(C("URL"), "https://r.openai.azure.com?api-version=2025-01-01"), { value: "https://r.openai.azure.com?api-version=2025-01-01" });
	assert.deepEqual(check(C("URL"), ""), { value: "" });
	for (const bad of ["a.test/v1", "ftp://a.test", "https://a .test", "https://"]) assert.match(check(C("URL"), bad).error, /服务商地址要以 http:\/\/ 或 https:\/\/ 开头/, bad);
	assert.deepEqual(check(C("Key"), "Bearer sk-abc"), { value: "sk-abc" });
	assert.match(check(C("Key"), "sk abc").error, /服务商的密钥里有空格或中文/);
	assert.match(check(C("Key"), "密钥").error, /服务商的密钥里有空格或中文/);
	assert.deepEqual(check(C("Model"), "gpt-4.1"), { value: "gpt-4.1" });
	assert.match(check(C("Model"), "gpt 4").error, /模型名称里不能有空格/);
	assert.deepEqual(check(C("Vision"), "AUTO"), { value: "auto" });
	assert.deepEqual(check(C("Vision"), "no"), { value: "no" });
	assert.match(check(C("Vision"), "maybe").error, /识图能力只能选：自动、能识图、不能识图/);
	assert.deepEqual(check(C("UserAgent"), "claude-cli/1.0 (external, cli)"), { value: "claude-cli/1.0 (external, cli)" });
	assert.match(check(C("UserAgent"), "中文UA").error, /User-Agent 只能是英文和符号/);
	assert.match(check(C("UserAgent"), "a\nb").error, /User-Agent里不能有换行/);
	assert.deepEqual(check(C("TokensField"), "max_completion_tokens"), { value: "max_completion_tokens" });
	assert.deepEqual(check(C("TokensField"), ""), { value: "" });
	assert.match(check(C("TokensField"), "max_foo").error, /回答长度字段只能选 max_tokens 或 max_completion_tokens/);
});

test("额外请求头、额外请求体参数：按 custom.mjs 的写法校验；通过的保留原来的写法（换行统一，首尾空白去掉）", () => {
	assert.deepEqual(check(C("Headers"), "X-A: 1\r\nX-B: 2\r\n"), { value: "X-A: 1\nX-B: 2" });
	assert.deepEqual(check(C("Headers"), ""), { value: "" });
	assert.deepEqual(check(C("Headers"), "没有冒号"), { error: "额外请求头第 1 行要写成「名称: 值」。" });
	assert.deepEqual(check(C("Headers"), "Host: x"), { error: "额外请求头不能设置 Host。" });
	assert.deepEqual(check(C("Body"), ' {"a": 1} '), { value: '{"a": 1}' });
	assert.deepEqual(check(C("Body"), ""), { value: "" });
	assert.match(check(C("Body"), "[1]").error, /额外请求体参数要写成 JSON 对象/);
});

test("Provider / ImageProvider 认 custom:<编号>（规范成小写）；不认的写法和不存在的设置项都拒绝；isSettingName 认固定项和自定义项", () => {
	assert.deepEqual(check("Provider", "custom:AB12CD"), { value: "custom:ab12cd" });
	assert.deepEqual(check("Provider", "custom:"), { error: "不认识的服务商：custom:" });
	assert.deepEqual(check("ImageProvider", "custom:ab12cd"), { value: "custom:ab12cd" });
	assert.deepEqual(check("ImageProvider", "relay"), { value: "relay" });
	assert.match(check("ImageProvider", "deepseek").error, /绘图只支持：grok、openai、gemini、relay，或者 OpenAI 兼容格式的自定义服务商/);
	assert.deepEqual(check(C("Nope"), "x"), { error: `不认识的设置项：${C("Nope")}` });
	assert.deepEqual(check("Custom_AB12CD_Name", "x"), { error: "不认识的设置项：Custom_AB12CD_Name" });
	assert.equal(isSettingName("Provider"), true);
	assert.equal(isSettingName("CustomIds"), true);
	assert.equal(isSettingName(C("Headers")), true);
	assert.equal(isSettingName(C("Nope")), false);
	assert.equal(isSettingName("whatever"), false);
	assert.ok(SETTING_NAMES.includes("CustomIds"));
	assert.ok(!SETTING_NAMES.some(name => name.startsWith("Custom_")), "固定的设置项里没有自定义服务商的（它们按名字规则认）");
});

// ---------- 保存的设置 ----------

test("saveSettings：CustomIds 里没有的编号，它的设置项一起删掉（删除服务商就是改编号清单）；留着的不受影响", () => {
	fresh();
	saveSettings({ set: { ...draft({ Key: "k1" }), ...draft({ Key: "k2" }, "x9y8z7"), CustomIds: "ab12cd,x9y8z7", Provider: "custom:x9y8z7" } });
	assert.equal(Object.keys(readSettings()).filter(name => name.startsWith("Custom_")).length, 10, "两份各 5 项：名称、格式、地址、模型、密钥");

	saveSettings({ set: { CustomIds: "ab12cd" } });
	const left = readSettings();
	assert.ok(Object.keys(left).every(name => !name.startsWith("Custom_x9y8z7_")));
	assert.equal(left[C("Key")], "k1");
	assert.equal(left.CustomIds, "ab12cd");
	assert.equal(left.Provider, "custom:x9y8z7", "Provider 不归它管（面板会同时改 Provider）");

	saveSettings({ set: { CustomIds: "" } });
	assert.deepEqual(readSettings(), { Provider: "custom:x9y8z7" }, "清单空了：整项删掉，所有自定义服务商的设置项都没了");
});

test("saveSettings：没有对应编号的残留设置项存不进去；remove 也可以点名删自定义服务商的设置项", () => {
	fresh();
	saveSettings({ set: { [C("Name")]: "孤儿" } });
	assert.deepEqual(readSettings(), {});
	saveSettings({ set: draft({ Headers: "X-A: 1" }) });
	assert.ok(C("Headers") in readSettings());
	saveSettings({ remove: [C("Headers")] });
	assert.ok(!(C("Headers") in readSettings()));
	assert.equal(readSettings()[C("Name")], "我的中转");
});

test("clearSettings：默认全清；keepCustom 只保留自定义服务商（编号清单和各项设置），别的都清掉；没有自定义服务商就整个存储删掉", () => {
	fresh();
	saveSettings({ set: { ...draft({ Key: "k1" }), Provider: "claude", Timeout: "70" } });
	clearSettings({ keepCustom: true });
	const kept = readSettings();
	assert.equal(Object.keys(kept).length, 6, "编号清单 + 名称、格式、地址、模型、密钥");
	assert.deepEqual(Object.keys(kept).filter(name => !name.startsWith("Custom")), [], "只剩自定义服务商的");
	assert.equal(kept.CustomIds, ID);
	assert.equal(kept[C("Key")], "k1");

	clearSettings();
	assert.deepEqual(readSettings(), {});
	assert.equal(surge.store.has("SiriLLMSettings"), false);

	saveSettings({ set: { Provider: "claude" } });
	clearSettings({ keepCustom: true });
	assert.equal(surge.store.has("SiriLLMSettings"), false, "没有自定义服务商可留，存储整个删掉");
});

test("loadArgs：自定义服务商的设置和别的设置一起并进参数，所有脚本都能读到", () => {
	fresh({ Provider: "grok", GrokKey: "module-key" });
	saveSettings({ set: { ...draft({ Key: "k1" }), Provider: `custom:${ID}` } });
	const args = loadArgs();
	assert.equal(args.GrokKey, "module-key");
	assert.equal(args[C("URL")], "https://r.test/v1");
	assert.equal(resolveConfig(args).label, "我的中转");
});

// ---------- 设置面板的后端接口 ----------

test("state：没有自定义服务商时 CustomIds 是空的、没有 Custom_ 开头的值；带着接口格式、模板、默认 User-Agent、数量上限", async () => {
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl" });
	const view = await api("state");
	assert.equal(view.values.CustomIds, "");
	assert.ok(!Object.keys(view.values).some(name => name.startsWith("Custom_")));
	assert.ok(!Object.keys(view.secrets).some(name => name.startsWith("Custom_")));
	assert.deepEqual(
		view.formats.map(item => item.id),
		["openai", "responses", "anthropic", "azure"],
	);
	assert.deepEqual(view.templates, TEMPLATES);
	assert.equal(view.defaults.userAgent, USER_AGENT);
	assert.equal(view.limits.custom, 20);
});

test("save + state：保存的自定义服务商出现在 values 里，密钥只给「有没有填」和遮住的样子；选用它之后 config 跟着变", async () => {
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl" });
	const secret = "sk-custom-secret-0123456789";
	const view = await api("save", { set: { ...draft({ Key: secret, Headers: "X-A: 1", Body: '{"a":1}', UserAgent: "UA/1", Vision: "no", TokensField: "max_completion_tokens" }), Provider: `custom:${ID}` } });
	assert.equal(view.values.Provider, `custom:${ID}`);
	assert.equal(view.values.CustomIds, ID);
	assert.deepEqual(
		["Name", "Format", "URL", "Model", "Vision", "UserAgent", "Headers", "Body", "TokensField"].map(field => view.values[C(field)]),
		["我的中转", "openai", "https://r.test/v1", "m1", "no", "UA/1", "X-A: 1", '{"a":1}', "max_completion_tokens"],
	);
	assert.deepEqual(view.secrets[C("Key")], { hint: "sk-c…6789" });
	assert.ok(!(C("Key") in view.values));
	assert.ok(!JSON.stringify(view).includes("sk-custom-secret"), "密钥不会出现在响应里");
	assert.deepEqual([view.config.ok, view.config.label, view.config.model], [true, "我的中转", "m1"]);
	assert.deepEqual(view.saved.filter(name => name.startsWith("Custom_")).sort(), ["Name", "Format", "URL", "Key", "Model", "Vision", "UserAgent", "Headers", "Body", "TokensField"].map(field => C(field)).sort());

	const blank = await api("save", { set: { [C("Key")]: "" } });
	assert.equal(blank.secrets[C("Key")], null, "清除密钥：没有填");
});

test("save：自定义服务商的设置有一项不合规矩就整批不保存，原因都说清楚", async () => {
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl" });
	await assert.rejects(api("save", { set: draft({ URL: "ftp://x", Headers: "坏掉", Format: "gemini" }) }), error => error instanceof ApiError && error.status === 400 && /服务商地址要以 http/.test(error.message) && /额外请求头第 1 行/.test(error.message) && /接口格式只能选/.test(error.message));
	assert.deepEqual(readSettings(), {});
	await assert.rejects(api("save", { set: { [C("Nope")]: "x" } }), /不认识的设置项/);
	await assert.rejects(api("save", { set: draft(), remove: ["Custom_ab12cd_Nope"] }), /要恢复的设置项不对/);
});

test("save：改编号清单就是删除服务商——它的设置、密钥都没了；另一份不受影响", async () => {
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl" });
	await api("save", { set: { ...draft({ Key: "k-one-0123456789" }), ...draft({ Key: "k-two-0123456789", Name: "第二份" }, "x9y8z7"), CustomIds: "ab12cd,x9y8z7" } });
	const view = await api("save", { set: { CustomIds: "x9y8z7" } });
	assert.equal(view.values.CustomIds, "x9y8z7");
	assert.ok(!(C("Name") in view.values));
	assert.ok(!(C("Key") in view.secrets));
	assert.equal(view.values[C("Name", "x9y8z7")], "第二份");
	assert.ok(view.secrets[C("Key", "x9y8z7")]);
	assert.ok(!JSON.stringify(view).includes("k-one-0123456789"));
});

test("reset：「恢复为模块参数」把面板里对模块参数的改动清掉，自定义服务商保留；clear-stats 不动设置", async () => {
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl", Timeout: "60" });
	await api("save", { set: { ...draft({ Key: "k-0123456789abcdef" }), Provider: `custom:${ID}`, Timeout: "70" } });
	const stats = await api("clear-stats");
	assert.equal(stats.values.Provider, `custom:${ID}`);
	const view = await api("reset");
	assert.equal(view.values.Provider, "grok", "Provider 退回模块参数");
	assert.equal(view.values.Timeout, "60");
	assert.equal(view.values[C("Name")], "我的中转", "自定义服务商还在");
	assert.ok(view.secrets[C("Key")]);
	assert.deepEqual(
		view.saved.filter(name => !name.startsWith("Custom")),
		[],
	);
});

test("test：用草稿里还没保存的自定义服务商问一句（Responses 格式），请求发到它的 /responses，带上它的请求头；不会保存", async t => {
	const up = await startFakeProvider({ chat: () => ({ body: { status: "completed", error: null, output: [{ type: "message", content: [{ type: "output_text", text: "来自草稿" }] }] } }) });
	t.after(() => up.close());
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl" });
	const result = await api("test", { values: { ...draft({ Format: "responses", URL: up.url, Key: "sk-draft-1", Headers: "X-A: 1", UserAgent: "UA/7" }), Provider: `custom:${ID}` }, prompt: "你好" });
	assert.deepEqual([result.ok, result.label, result.model, result.reply], [true, "我的中转", "m1", "来自草稿"]);
	assert.equal(up.requests[0].url, "/v1/responses");
	assert.equal(up.requests[0].headers.authorization, "Bearer sk-draft-1");
	assert.equal(up.requests[0].headers["x-a"], "1");
	assert.equal(up.requests[0].headers["user-agent"], "UA/7");
	assert.deepEqual(readSettings(), {});
	assert.ok(!JSON.stringify(result).includes("sk-draft-1"));
});

test("models：自定义服务商列模型——对话模型把嵌入、语音、画图这类放进 hidden，选绘图模型时全都在 models 里；带上它的 User-Agent；模型名没填也能列", async t => {
	const up = await startFakeProvider({ other: () => ({ body: { data: [{ id: "gpt-5" }, { id: "text-embedding-3-small" }, { id: "whisper-1" }, { id: "b-model" }, { id: "gpt-image-1" }, { id: "FLUX.1-dev" }] } }) });
	t.after(() => up.close());
	fresh();
	const values = { ...draft({ URL: up.url, Key: "sk-1", UserAgent: "UA/8", Headers: "X-A: 1", Model: "" }), Provider: `custom:${ID}` };
	const chat = await api("models", { values, target: "chat" });
	assert.deepEqual(chat, { ok: true, models: ["b-model", "gpt-5"], hidden: ["FLUX.1-dev", "gpt-image-1", "text-embedding-3-small", "whisper-1"] });
	assert.equal(up.requests[0].url, "/v1/models");
	assert.equal(up.requests[0].headers["user-agent"], "UA/8");
	assert.equal(up.requests[0].headers["x-a"], "1");
	assert.equal(up.requests[0].headers.authorization, "Bearer sk-1");

	const image = await api("models", { values: { ...values, ImageProvider: `custom:${ID}` }, target: "image" });
	assert.deepEqual(image.hidden, []);
	assert.equal(image.models.length, 6);
});

test("models：Azure 列不出部署，直接说明；Claude 格式带 limit 参数和两种认证头", async t => {
	const up = await startFakeProvider({ other: () => ({ body: { data: [{ id: "claude-x" }] } }) });
	t.after(() => up.close());
	fresh();
	assert.deepEqual(await api("models", { values: { ...draft({ Format: "azure", URL: "https://res.openai.azure.com" }), Provider: `custom:${ID}` }, target: "chat" }), { ok: false, error: "Azure OpenAI 没法列出部署，请直接填部署名称。" });
	const result = await api("models", { values: { ...draft({ Format: "anthropic", URL: up.url, Key: "sk-ant-1" }), Provider: `custom:${ID}` }, target: "chat" });
	assert.deepEqual(result, { ok: true, models: ["claude-x"], hidden: [] });
	assert.equal(up.requests[0].url, "/v1/models?limit=1000");
	assert.equal(up.requests[0].headers["x-api-key"], "sk-ant-1");
	assert.equal(up.requests[0].headers.authorization, "Bearer sk-ant-1");
	assert.equal(up.requests[0].headers["anthropic-version"], "2023-06-01");
});

test("draw：用自定义服务商画图，请求带它的请求头；Claude 格式的服务商说明不能画图", async t => {
	const png = fakePng(64, 48, 100);
	const up = await startFakeProvider({ image: () => ({ body: { data: [{ b64_json: bytesToBase64(png) }] } }) });
	t.after(() => up.close());
	fresh();
	const ok = await api("draw", { values: { ...draft({ URL: up.url, Key: "sk-1", Headers: "X-A: 1" }), ImageProvider: `custom:${ID}`, ImageModel: "img-1" }, prompt: "一只猫" });
	assert.deepEqual([ok.ok, ok.label, ok.model, ok.width, ok.height], [true, "我的中转", "img-1", 64, 48]);
	assert.equal(up.requests[0].url, "/v1/images/generations");
	assert.equal(up.requests[0].body.model, "img-1");
	assert.equal(up.requests[0].body.prompt, "一只猫");
	assert.equal(up.requests[0].headers["x-a"], "1");
	const refused = await api("draw", { values: { ...draft({ Format: "anthropic", URL: up.url }), ImageProvider: `custom:${ID}`, ImageModel: "img-1" } });
	assert.equal(refused.ok, false);
	assert.match(refused.error, /不能画图/);
});

test("state：选中的自定义服务商删掉了，config 说明原因，Provider 的值原样保留（面板据此提醒重选）", async () => {
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl" });
	await api("save", { set: { ...draft(), Provider: `custom:${ID}` } });
	const view = await api("save", { set: { CustomIds: "" } });
	assert.equal(view.values.Provider, `custom:${ID}`);
	assert.equal(view.config.ok, false);
	assert.match(view.config.error, /找不到这个自定义服务商，可能已经删掉了/);
});

test("所有接口的响应里都不会出现自定义服务商的密钥", async t => {
	const secret = "sk-TOP-SECRET-custom-0123456789";
	const up = await startFakeProvider({
		chat: () => ({ body: { choices: [{ message: { content: "ok" } }] } }),
		image: () => ({ body: { data: [{ b64_json: bytesToBase64(fakePng(32, 32)) }] } }),
		other: () => ({ body: { data: [{ id: "m1" }] } }),
	});
	t.after(() => up.close());
	fresh({ Provider: "grok", GrokKey: "xai-abcdefghijkl" });
	const set = { ...draft({ URL: up.url, Key: secret }), Provider: `custom:${ID}`, ImageProvider: `custom:${ID}`, ImageModel: "i" };
	const responses = [
		await api("save", { set }),
		await api("state"),
		await api("test", { values: set }),
		await api("models", { values: set }),
		await api("draw", { values: set }),
		await api("balance"),
		await api("clear-stats"),
		await api("reset"),
		await api("save", { set: { [C("Key")]: `${secret}-new` } }),
		await api("save", { set: { [C("Key")]: "含 空格" } }).catch(error => ({ error: error.message })),
	];
	const text = JSON.stringify(responses);
	assert.ok(text.length > 1000);
	assert.ok(!text.includes("TOP-SECRET"), "响应里出现了密钥");
});
