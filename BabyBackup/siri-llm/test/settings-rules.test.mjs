import assert from "node:assert/strict";
import { test } from "node:test";
import { ARGUMENTS } from "../src/arguments.mjs";
import { TIMEOUT } from "../src/config.mjs";
import { SETTING_NAMES, normalizeValues } from "../src/settings-rules.mjs";

/** 校验单独一项，返回 { value } 或 { error } */
function check(name, raw) {
	const { values, errors } = normalizeValues({ [name]: raw });
	return errors.length ? { error: errors[0].error } : { value: values[name] };
}

test("每个模块参数都有校验规则，每条规则也都对应一个模块参数；只有 CustomIds（自定义服务商的编号清单，没法写进模块参数）是面板独有的", () => {
	assert.deepEqual([...SETTING_NAMES].sort(), [...ARGUMENTS.map(item => item.name), "CustomIds"].sort());
});

test("Provider：别名和大小写规范成内置名称；不认识的报错；空值保留", () => {
	assert.deepEqual(check("Provider", " XAI "), { value: "grok" });
	assert.deepEqual(check("Provider", "anthropic"), { value: "claude" });
	assert.deepEqual(check("Provider", "中转"), { value: "relay" });
	assert.deepEqual(check("Provider", ""), { value: "" });
	assert.match(check("Provider", "bard").error, /不认识的服务商：bard/);
});

test("密钥：去掉首尾空白和开头的 Bearer；有空格、中文、换行、太长都拒绝", () => {
	assert.deepEqual(check("GrokKey", "  xai-abc123  "), { value: "xai-abc123" });
	assert.deepEqual(check("ClaudeKey", "Bearer sk-ant-abc"), { value: "sk-ant-abc" });
	assert.deepEqual(check("RelayKey", ""), { value: "" });
	assert.match(check("OpenAIKey", "sk abc").error, /GPT 的密钥里有空格或中文/);
	assert.match(check("GeminiKey", "密钥abc").error, /Gemini 的密钥里有空格或中文/);
	assert.match(check("DeepSeekKey", "sk-a\nb").error, /DeepSeek 的密钥里不能有换行/);
	assert.match(check("GrokKey", "k".repeat(401)).error, /太长了，最多 400/);
	assert.deepEqual(check("GrokKey", "k".repeat(400)), { value: "k".repeat(400) });
});

test("模型名称（含绘图模型）：单行、不能有空格；太长拒绝", () => {
	assert.deepEqual(check("GrokModel", " grok-4 "), { value: "grok-4" });
	assert.deepEqual(check("ImageModel", "gpt-image-1"), { value: "gpt-image-1" });
	assert.deepEqual(check("RelayModel", ""), { value: "" });
	assert.match(check("ClaudeModel", "claude sonnet").error, /Claude 的模型名称里不能有空格/);
	assert.match(check("ImageModel", "a\tb").error, /绘图的模型名称里不能有换行或特殊字符/);
	assert.match(check("OpenAIModel", "m".repeat(201)).error, /太长了，最多 200/);
});

test("中转地址：必须 http(s)；只写域名时补 /v1；有空格拒绝；空值保留", () => {
	assert.deepEqual(check("RelayURL", " https://example.com/ "), { value: "https://example.com/v1" });
	assert.deepEqual(check("RelayURL", "http://127.0.0.1:3100/v1/"), { value: "http://127.0.0.1:3100/v1" });
	assert.deepEqual(check("RelayURL", ""), { value: "" });
	assert.match(check("RelayURL", "example.com/v1").error, /要以 http:\/\/ 或 https:\/\/ 开头/);
	assert.match(check("RelayURL", "https://a b.com/v1").error, /要以 http:\/\/ 或 https:\/\/ 开头/);
	assert.match(check("RelayURL", "https://a.com\n/v1").error, /不能有换行/);
});

test("接口格式：claude 归一成 anthropic；乱填拒绝", () => {
	assert.deepEqual(check("RelayFormat", "OpenAI"), { value: "openai" });
	assert.deepEqual(check("RelayFormat", "claude"), { value: "anthropic" });
	assert.deepEqual(check("RelayFormat", "anthropic"), { value: "anthropic" });
	assert.deepEqual(check("RelayFormat", ""), { value: "" });
	assert.match(check("RelayFormat", "gemini").error, /只能选 OpenAI 或 Claude/);
});

test("绘图服务商：只收能画图的，空值表示不画图", () => {
	assert.deepEqual(check("ImageProvider", "OpenAI"), { value: "openai" });
	assert.deepEqual(check("ImageProvider", "xai"), { value: "grok" });
	assert.deepEqual(check("ImageProvider", ""), { value: "" });
	assert.match(check("ImageProvider", "claude").error, /绘图只支持：grok、openai、gemini、relay/);
	assert.match(check("ImageProvider", "deepseek").error, /绘图只支持/);
});

test("系统提示词：保留引号、换行和中文，统一换行符，去掉首尾空白和控制字符；太长拒绝", () => {
	assert.deepEqual(check("SystemPrompt", '  你是"助手"，\r\n回答要简短。\r\n  '), { value: '你是"助手"，\n回答要简短。' });
	assert.deepEqual(check("SystemPrompt", "a\u0000b\u0007c\td"), { value: "abc\td" });
	assert.deepEqual(check("SystemPrompt", ""), { value: "" });
	assert.deepEqual(check("SystemPrompt", "x".repeat(8000)), { value: "x".repeat(8000) });
	assert.match(check("SystemPrompt", "x".repeat(8001)).error, /系统提示词太长了，最多 8000/);
});

test("回答长度上限 / 最多等待秒数：整数、有范围、空值表示不设", () => {
	assert.deepEqual(check("MaxTokens", "2048"), { value: "2048" });
	assert.deepEqual(check("MaxTokens", " 007 "), { value: "7" });
	assert.deepEqual(check("MaxTokens", ""), { value: "" });
	for (const bad of ["0", "-5", "1.5", "abc", "1000001", "99999999999"]) assert.match(check("MaxTokens", bad).error, /回答长度上限要填 1 到 1000000/, bad);

	assert.deepEqual(check("Timeout", String(TIMEOUT.min)), { value: String(TIMEOUT.min) });
	assert.deepEqual(check("Timeout", String(TIMEOUT.max)), { value: String(TIMEOUT.max) });
	assert.deepEqual(check("Timeout", ""), { value: "" });
	for (const bad of [String(TIMEOUT.min - 1), String(TIMEOUT.max + 1), "x", "60.5"]) assert.match(check("Timeout", bad).error, /要填 10 到 110 之间的整数/, bad);
	assert.deepEqual(check("Timeout", 60), { value: "60" }, "数字也接受");
});

test("请求策略 / 账号名格式 / 日志等级", () => {
	assert.deepEqual(check("Policy", " Proxy "), { value: "Proxy" });
	assert.match(check("Policy", "a\nb").error, /请求策略里不能有换行/);
	assert.deepEqual(check("AccountText", "{model} · {balance}"), { value: "{model} · {balance}" });
	assert.match(check("AccountText", "x".repeat(201)).error, /账号名格式太长了/);
	assert.deepEqual(check("LogLevel", "debug"), { value: "DEBUG" });
	assert.deepEqual(check("LogLevel", ""), { value: "" });
	assert.match(check("LogLevel", "LOUD").error, /日志等级只能选/);
});

test("整批校验：所有错误一起列出；不认识的名称、不是文字的值、不是对象的整体都被拒绝", () => {
	const mixed = normalizeValues({ GrokKey: "ok-key", Timeout: "5", GrokModel: "a b", Nope: "1", MaxTokens: { n: 1 } });
	assert.deepEqual(mixed.values, { GrokKey: "ok-key" });
	assert.deepEqual(mixed.errors.map(item => item.name).sort(), ["GrokModel", "MaxTokens", "Nope", "Timeout"]);
	assert.match(mixed.errors.find(item => item.name === "Nope").error, /不认识的设置项：Nope/);
	assert.match(mixed.errors.find(item => item.name === "MaxTokens").error, /不是文字/);

	for (const bad of [null, undefined, "x", 5, [], [["GrokKey", "k"]]]) {
		const result = normalizeValues(bad);
		assert.equal(result.errors.length, 1, String(bad));
		assert.deepEqual(result.values, {});
	}
	assert.deepEqual(normalizeValues({}), { values: {}, errors: [] });
});

test("原型链上的名字（toString、__proto__ 等）不会被当成设置项", () => {
	for (const name of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
		const { values, errors } = normalizeValues(JSON.parse(`{"${name}":"x"}`));
		assert.deepEqual(values, {}, name);
		assert.equal(errors.length, 1, name);
	}
});

test("创作提示词：和系统提示词一样（保留引号、换行，统一换行符，限制长度）；出错说明里说的是创作提示词", () => {
	assert.deepEqual(check("ComposePrompt", "  你是\"写手\"，\r\n写短一点。 "), { value: "你是\"写手\"，\n写短一点。" });
	assert.deepEqual(check("ComposePrompt", ""), { value: "" });
	assert.deepEqual(check("ComposePrompt", "x".repeat(8000)), { value: "x".repeat(8000) });
	assert.match(check("ComposePrompt", "x".repeat(8001)).error, /创作提示词太长了，最多 8000/);
	assert.ok(!check("ComposePrompt", "x".repeat(8001)).error.includes("系统提示词"));
});

test("接管项的开关：说「开」或「关」的各种写法都认，统一存成 1 / 0；乱写拒绝", () => {
	for (const name of ["EnableChat", "EnableCompose", "EnableVision", "EnableAccount"]) {
		for (const on of ["1", "true", "ON", " yes ", "开", "打开", "开启", "启用"]) assert.deepEqual(check(name, on), { value: "1" }, `${name} ${on}`);
		for (const off of ["0", "false", "Off", "no", "关", "关闭", "禁用"]) assert.deepEqual(check(name, off), { value: "0" }, `${name} ${off}`);
		for (const bad of ["", "2", "maybe", "开关", "-1", "1.0"]) assert.match(check(name, bad).error, /开关只能填 1（打开）或 0（关闭）/, `${name} ${bad}`);
	}
	assert.deepEqual(check("EnableChat", 1), { value: "1" }, "数字也接受");
	assert.deepEqual(check("EnableChat", 0), { value: "0" });
});

test("视觉智能提示词：和系统提示词一样（保留引号、换行，统一换行符，限制长度）；出错说明里说的是视觉智能提示词", () => {
	assert.deepEqual(check("VisionPrompt", "  你是\"识图\"助手，\r\n简洁点。 "), { value: "你是\"识图\"助手，\n简洁点。" });
	assert.deepEqual(check("VisionPrompt", ""), { value: "" });
	assert.match(check("VisionPrompt", "x".repeat(8001)).error, /视觉智能提示词太长了，最多 8000/);
	assert.ok(!check("VisionPrompt", "x".repeat(8001)).error.includes("系统提示词"));
});

test("订阅登录的登录方式与订阅模型名：apikey / oauth 及别名规范成固定值，乱填拒绝", () => {
	for (const name of ["OpenAIAuth", "ClaudeAuth"]) {
		for (const raw of ["", "apikey", "API", " key "]) assert.deepEqual(check(name, raw), { value: "apikey" }, `${name} ${raw}`);
		for (const raw of ["oauth", " OAuth ", "subscription", "sub"]) assert.deepEqual(check(name, raw), { value: "oauth" }, `${name} ${raw}`);
		assert.match(check(name, "magic").error, /只能选 apikey（API 密钥）或 oauth（订阅登录）/);
	}
	assert.deepEqual(check("OpenAIOAuthModel", " gpt-6-codex "), { value: "gpt-6-codex" });
	assert.deepEqual(check("ClaudeOAuthModel", "claude-sonnet-5-5"), { value: "claude-sonnet-5-5" });
	assert.deepEqual(check("ClaudeOAuthModel", ""), { value: "" });
	assert.match(check("OpenAIOAuthModel", "a b").error, /GPT 的订阅模型名称里不能有空格/);
});
