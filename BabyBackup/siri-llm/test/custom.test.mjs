import assert from "node:assert/strict";
import { test } from "node:test";
import { CUSTOM_FIELDS, FORMATS, MAX_CUSTOM, TEMPLATES, customName, customProviderId, isCustomId, parseBody, parseCustomName, parseHeaders, parseIds, parseProviderId, readCustom, resolveCustom } from "../src/custom.mjs";
import { DEFAULT_AZURE_VERSION, normalizeAzureURL, normalizeRelayURL } from "../src/urls.mjs";

/** 一份自定义服务商的设置（编号 ab12cd），再加上编号清单 */
const profile = (extra = {}, id = "ab12cd") => ({ CustomIds: id, ...Object.fromEntries(Object.entries(extra).map(([field, value]) => [customName(id, field), value])) });

test("parseIds：按逗号拆开，去空白、转小写、去重，认不得的编号和超出的部分忽略", () => {
	assert.deepEqual(parseIds("ab12cd,x9y8z7"), ["ab12cd", "x9y8z7"]);
	assert.deepEqual(parseIds("AB12CD"), ["ab12cd"], "大写的编号也认，转成小写");
	assert.deepEqual(parseIds(" AB12CD , ab12cd ,, x9y8z7 "), ["ab12cd", "x9y8z7"]);
	assert.deepEqual(parseIds("ab,ab12cd,带中文,abc-def,ABCDEFGHIJKLM"), ["ab12cd"], "太短、带符号、太长的都不要");
	assert.deepEqual(parseIds(""), []);
	assert.deepEqual(parseIds(undefined), []);
	assert.deepEqual(parseIds(null), []);
	assert.deepEqual(parseIds(12345), ["12345"], "数字也是文字");
	const many = Array.from({ length: 30 }, (_, index) => `id${String(index).padStart(3, "0")}`).join(",");
	assert.equal(parseIds(many).length, MAX_CUSTOM);
	assert.equal(MAX_CUSTOM, 20);
});

test("customName / parseCustomName：设置项的名字拆得回去；别的名字、大写编号、没有的项都不算", () => {
	assert.equal(customName("ab12cd", "URL"), "Custom_ab12cd_URL");
	for (const field of CUSTOM_FIELDS) assert.deepEqual(parseCustomName(customName("ab12cd", field)), { id: "ab12cd", field });
	for (const bad of ["Custom_ab12cd_Nope", "Custom_AB12CD_URL", "Custom_ab_URL", "custom_ab12cd_URL", "Custom_ab12cd_", "RelayURL", "CustomIds", "Custom_ab12cd_URLx", "xCustom_ab12cd_URL"]) assert.equal(parseCustomName(bad), null, bad);
});

test("编号和 Provider 的写法：custom:<编号>，不分大小写；不合规矩的不认", () => {
	assert.equal(customProviderId("ab12cd"), "custom:ab12cd");
	assert.equal(parseProviderId("custom:ab12cd"), "ab12cd");
	assert.equal(parseProviderId("  CUSTOM:AB12CD "), "ab12cd");
	for (const bad of ["custom:", "custom:ab", "custom:ab-12", "relay", "", undefined, null, "custom", "xcustom:ab12cd", "custom:ab12cd:x"]) assert.equal(parseProviderId(bad), null, String(bad));
	assert.equal(isCustomId("ab12cd"), true);
	assert.equal(isCustomId("AB12CD"), false);
});

test("parseHeaders：一行一个「名称: 值」，空行忽略，值里的冒号保留", () => {
	assert.deepEqual(parseHeaders("HTTP-Referer: https://example.com\n\n  X-Title:  Siri  \r\nX-Time: 12:30"), {
		ok: true,
		value: { "HTTP-Referer": "https://example.com", "X-Title": "Siri", "X-Time": "12:30" },
	});
	assert.deepEqual(parseHeaders(""), { ok: true, value: {} });
	assert.deepEqual(parseHeaders(undefined), { ok: true, value: {} });
	assert.deepEqual(parseHeaders("X-Empty:"), { ok: true, value: { "X-Empty": "" } }, "值可以是空的");
});

test("parseHeaders：每种不合规矩的写法都说明是哪一行、哪里不对", () => {
	assert.deepEqual(parseHeaders("没有冒号"), { ok: false, error: "额外请求头第 1 行要写成「名称: 值」。" });
	assert.deepEqual(parseHeaders("A: 1\n: 值"), { ok: false, error: "额外请求头第 2 行要写成「名称: 值」。" });
	assert.deepEqual(parseHeaders("\nBad Name: 1"), { ok: false, error: "额外请求头第 2 行的名称不对，只能用英文字母、数字和 -。" });
	assert.deepEqual(parseHeaders("X-Title: 中文"), { ok: false, error: "额外请求头第 1 行的值只能是英文和符号，最多 400 个字。" });
	assert.deepEqual(parseHeaders(`X-Long: ${"a".repeat(401)}`), { ok: false, error: "额外请求头第 1 行的值只能是英文和符号，最多 400 个字。" });
	for (const reserved of ["Host", "content-length", "Transfer-Encoding", "CONNECTION"]) assert.deepEqual(parseHeaders(`${reserved}: x`), { ok: false, error: `额外请求头不能设置 ${reserved}。` });
	const eleven = Array.from({ length: 11 }, (_, index) => `X-H${index}: v`).join("\n");
	assert.deepEqual(parseHeaders(eleven), { ok: false, error: "额外请求头最多 10 行。" });
	assert.equal(parseHeaders(eleven.split("\n").slice(0, 10).join("\n")).ok, true, "10 行刚好可以");
});

test("parseBody：留空表示没有；要是 JSON 对象；数组、数字、坏掉的 JSON、太长、危险的键名都拒绝", () => {
	assert.deepEqual(parseBody(""), { ok: true, value: {} });
	assert.deepEqual(parseBody("  \n "), { ok: true, value: {} });
	assert.deepEqual(parseBody(undefined), { ok: true, value: {} });
	assert.deepEqual(parseBody('{"enable_thinking": false, "extra": {"a": [1, 2]}}'), { ok: true, value: { enable_thinking: false, extra: { a: [1, 2] } } });
	const shape = { ok: false, error: '额外请求体参数要写成 JSON 对象，例如 {"enable_thinking": false}。' };
	for (const bad of ["[1,2]", "42", '"text"', "null", "true", "{bad json}", "enable_thinking: false"]) assert.deepEqual(parseBody(bad), shape, bad);
	assert.deepEqual(parseBody(`{"a":"${"x".repeat(4000)}"}`), { ok: false, error: "额外请求体参数太长了，最多 4000 个字。" });
	assert.deepEqual(parseBody('{"__proto__": {"polluted": 1}}'), { ok: false, error: "额外请求体参数里不能用 __proto__。" });
	assert.deepEqual(parseBody('{"constructor": 1}'), { ok: false, error: "额外请求体参数里不能用 constructor。" });
	assert.equal(({}).polluted, undefined);
});

test("readCustom：没填的项用默认值；格式、识图、长度字段认不得就退回默认；密钥开头多的 Bearer 去掉；请求头和请求体坏了当作没有", () => {
	const blank = readCustom({}, "ab12cd");
	assert.deepEqual(blank, { id: "ab12cd", exists: false, name: "未命名服务商", format: "openai", url: "", key: "", model: "", vision: "auto", userAgent: "", headers: {}, body: {}, tokensField: "" });

	const full = readCustom(
		profile({ Name: " 我的中转 ", Format: "responses", URL: " https://x.test/v1 ", Key: "Bearer sk-1", Model: "m1", Vision: "no", UserAgent: "Claude-Code/1.0", Headers: "X-A: 1", Body: '{"a":1}', TokensField: "max_completion_tokens" }),
		"ab12cd",
	);
	assert.deepEqual(full, { id: "ab12cd", exists: true, name: "我的中转", format: "responses", url: "https://x.test/v1", key: "sk-1", model: "m1", vision: "no", userAgent: "Claude-Code/1.0", headers: { "X-A": "1" }, body: { a: 1 }, tokensField: "max_completion_tokens" });

	const odd = readCustom(profile({ Format: "gemini", Vision: "maybe", TokensField: "max_foo", Headers: "坏掉", Body: "{坏掉}" }), "ab12cd");
	assert.deepEqual([odd.format, odd.vision, odd.tokensField, odd.headers, odd.body], ["openai", "auto", "", {}, {}]);

	assert.equal(readCustom({ CustomIds: "x9y8z7" }, "ab12cd").exists, false, "编号清单里没有就是不存在");
});

test("resolveCustom：OpenAI 兼容 / Responses / Claude 格式——地址只写域名自动补 /v1，识图默认「能」，没填的高级项是 undefined", () => {
	for (const format of ["openai", "responses", "anthropic"]) {
		const cfg = resolveCustom(profile({ Name: "中转甲", Format: format, URL: "https://relay.test", Key: "k", Model: "m" }), "ab12cd");
		assert.deepEqual(cfg, {
			ok: true,
			provider: "custom:ab12cd",
			label: "中转甲",
			format,
			baseURL: "https://relay.test/v1",
			key: "k",
			model: "m",
			vision: true,
			site: "https://relay.test",
			maxTokensField: undefined,
			userAgent: undefined,
			headers: undefined,
			body: undefined,
			thirdParty: true,
		});
	}
	const own = resolveCustom(profile({ Format: "openai", URL: "https://relay.test/openai/v1/", Model: "m" }), "ab12cd");
	assert.equal(own.baseURL, "https://relay.test/openai/v1", "写了路径就原样用，只去掉末尾斜杠");
	assert.equal(own.key, "", "密钥可以不填");
});

test("resolveCustom：识图、长度字段、User-Agent、请求头、请求体参数都带进配置", () => {
	const cfg = resolveCustom(profile({ URL: "https://r.test/v1", Model: "m", Vision: "no", TokensField: "max_completion_tokens", UserAgent: "UA/1", Headers: "X-A: 1", Body: '{"enable_thinking":false}' }), "ab12cd");
	assert.equal(cfg.vision, false);
	assert.equal(cfg.maxTokensField, "max_completion_tokens");
	assert.equal(cfg.userAgent, "UA/1");
	assert.deepEqual(cfg.headers, { "X-A": "1" });
	assert.deepEqual(cfg.body, { enable_thinking: false });
	assert.equal(resolveCustom(profile({ URL: "https://r.test/v1", Model: "m", Vision: "yes" }), "ab12cd").vision, true);
	assert.equal(resolveCustom(profile({ URL: "https://r.test/v1", Model: "m", Vision: "auto" }), "ab12cd").vision, true);
});

test("resolveCustom：Azure——地址整理成资源地址，api-version 从地址里取（没有就用默认），模型处是部署名", () => {
	const cfg = resolveCustom(profile({ Name: "Azure 甲", Format: "azure", URL: "https://res.openai.azure.com/openai/deployments/old/chat/completions?api-version=2025-01-01-preview", Model: "gpt4o-prod" }), "ab12cd");
	assert.equal(cfg.baseURL, "https://res.openai.azure.com");
	assert.equal(cfg.apiVersion, "2025-01-01-preview");
	assert.equal(cfg.model, "gpt4o-prod");
	assert.equal(cfg.site, "https://res.openai.azure.com");
	assert.equal(resolveCustom(profile({ Format: "azure", URL: "https://res.openai.azure.com/", Model: "d" }), "ab12cd").apiVersion, DEFAULT_AZURE_VERSION);
	assert.equal("apiVersion" in resolveCustom(profile({ Format: "openai", URL: "https://r.test", Model: "m" }), "ab12cd"), false, "不是 Azure 就没有这一项");
});

test("resolveCustom：失败时给出原因——不存在、地址没填或不合规矩、模型没填（Azure 说「部署名」）；失败的结果里仍带着名字和模型，面板能显示", () => {
	const gone = resolveCustom({ CustomIds: "x9y8z7" }, "ab12cd");
	assert.equal(gone.ok, false);
	assert.equal(gone.error, "找不到这个自定义服务商，可能已经删掉了。请在设置面板的「模型」页重新选一家。");
	assert.equal(gone.provider, "custom:ab12cd");
	assert.equal(gone.label, "自定义服务商");

	const noURL = resolveCustom(profile({ Name: "甲", Model: "m" }), "ab12cd");
	assert.equal(noURL.error, "甲 的地址没填，或不是以 http:// 或 https:// 开头。");
	assert.equal(noURL.label, "甲");
	assert.equal(resolveCustom(profile({ Name: "甲", URL: "relay.test/v1", Model: "m" }), "ab12cd").error, "甲 的地址没填，或不是以 http:// 或 https:// 开头。");
	assert.equal(resolveCustom(profile({ Name: "甲", Format: "azure", URL: "ftp://x", Model: "m" }), "ab12cd").error, "甲 的地址没填，或不是以 http:// 或 https:// 开头。");

	const noModel = resolveCustom(profile({ Name: "甲", URL: "https://r.test" }), "ab12cd");
	assert.equal(noModel.error, "甲 的模型名称没填。");
	assert.equal(resolveCustom(profile({ Name: "甲", Format: "azure", URL: "https://r.test" }), "ab12cd").error, "甲 的部署名没填。");
	assert.equal(resolveCustom(profile({ URL: "https://r.test", Model: "" }), "ab12cd").label, "未命名服务商");
	assert.equal(resolveCustom(profile({ Name: "乙", URL: "https://r.test" }), "ab12cd").model, "");
});

test("normalizeAzureURL：只留资源地址；多写的 /openai、/openai/v1、整条接口地址都去掉；api-version 单独取出", () => {
	const expectations = [
		["https://r.openai.azure.com", "https://r.openai.azure.com", DEFAULT_AZURE_VERSION],
		["https://r.openai.azure.com/", "https://r.openai.azure.com", DEFAULT_AZURE_VERSION],
		["  https://r.openai.azure.com/openai  ", "https://r.openai.azure.com", DEFAULT_AZURE_VERSION],
		["https://r.openai.azure.com/openai/v1", "https://r.openai.azure.com", DEFAULT_AZURE_VERSION],
		["https://r.openai.azure.com/openai/v1/chat/completions", "https://r.openai.azure.com", DEFAULT_AZURE_VERSION],
		["https://r.openai.azure.com/openai/deployments/gpt4/chat/completions", "https://r.openai.azure.com", DEFAULT_AZURE_VERSION],
		["https://r.openai.azure.com/openai/deployments/gpt4/chat/completions?api-version=2024-06-01", "https://r.openai.azure.com", "2024-06-01"],
		["https://r.openai.azure.com?foo=1&api-version=2025-03-01-preview&bar=2", "https://r.openai.azure.com", "2025-03-01-preview"],
		["http://127.0.0.1:8080/azure", "http://127.0.0.1:8080/azure", DEFAULT_AZURE_VERSION],
		["https://gateway.test/openai-proxy", "https://gateway.test/openai-proxy", DEFAULT_AZURE_VERSION],
	];
	for (const [raw, baseURL, apiVersion] of expectations) assert.deepEqual(normalizeAzureURL(raw), { baseURL, apiVersion }, raw);
	for (const bad of ["", "r.openai.azure.com", "ftp://x.test", "https://", "//x.test"]) assert.equal(normalizeAzureURL(bad), null, bad);
	assert.equal(DEFAULT_AZURE_VERSION, "2024-10-21");
});

test("normalizeRelayURL 搬到了 urls.mjs，config.mjs 里仍然能取到同一个函数", async () => {
	const config = await import("../src/config.mjs");
	assert.equal(config.normalizeRelayURL, normalizeRelayURL);
	assert.equal(normalizeRelayURL("https://a.test"), "https://a.test/v1");
});

test("FORMATS：四种接口格式，每种有名字、地址示例、模型一栏的叫法和说明（一句一行）", () => {
	assert.deepEqual(
		FORMATS.map(item => item.id),
		["openai", "responses", "anthropic", "azure"],
	);
	for (const item of FORMATS) {
		assert.ok(item.label && item.urlPlaceholder.startsWith("https://") && item.modelTitle && item.note, item.id);
		for (const line of item.note.split("\n")) assert.ok(line.length > 0 && line === line.trim() && /[。…]$/.test(line), `${item.id}：${line}`);
	}
	assert.equal(FORMATS.find(item => item.id === "azure").modelTitle, "部署名");
});

test("TEMPLATES：编号不重复，格式都认得，地址要么留空要么是合规的 http(s) 地址（用不着再补 /v1），名字不长，分组固定", () => {
	assert.ok(TEMPLATES.length >= 15);
	assert.equal(new Set(TEMPLATES.map(item => item.id)).size, TEMPLATES.length);
	const formats = FORMATS.map(item => item.id);
	for (const item of TEMPLATES) {
		assert.ok(formats.includes(item.format), `${item.id} 的格式`);
		assert.ok(["通用", "常用服务", "本机"].includes(item.group), `${item.id} 的分组`);
		assert.ok(item.name.length > 0 && item.name.length <= 30, `${item.id} 的名字`);
		assert.deepEqual(Object.keys(item).sort(), ["format", "group", "id", "name", "note", "url"], `${item.id} 的字段`);
		if (item.url) {
			assert.match(item.url, /^https:\/\/[^/\s]+(\/\S*)?$/, `${item.id} 的地址`);
			assert.ok(!item.url.endsWith("/"), `${item.id} 的地址不要以斜杠结尾`);
			if (item.format !== "azure") assert.equal(normalizeRelayURL(item.url), item.url, `${item.id} 的地址已经写到 /v1 一类的前缀`);
		}
	}
	assert.equal(TEMPLATES.find(item => item.id === "azure").format, "azure");
	assert.equal(TEMPLATES.find(item => item.id === "openai-responses").format, "responses");
	for (const item of TEMPLATES.filter(entry => entry.group === "本机")) assert.equal(item.url, "", `${item.id}：本机服务的地址要用户自己填电脑的局域网地址`);
});
