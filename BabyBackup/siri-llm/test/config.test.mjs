import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_ACCOUNT_TEXT, IMAGE_PROVIDERS, TIMEOUT, defaultSystemPrompt, maskKey, normalizeRelayURL, parseArgument, resolveConfig, resolveImageConfig } from "../src/config.mjs";
import { DEFAULT_COMPOSE_PROMPT } from "../src/compose.mjs";
import { DEFAULT_VISION_PROMPT } from "../src/vision.mjs";
import { resolveProviderName } from "../src/providers.mjs";
import { argString } from "./helpers.mjs";

test("parseArgument：值里可以放 & = % + 这些字符，不会被截断", () => {
	const system = "回答不要超过100%，1+1=2 & 别的";
	const args = parseArgument(argString({ Provider: "claude", ClaudeKey: "sk-ant-abc==", SystemPrompt: system, LogLevel: "INFO" }));
	assert.equal(args.Provider, "claude");
	assert.equal(args.ClaudeKey, "sk-ant-abc==");
	assert.equal(args.SystemPrompt, system);
	assert.equal(args.LogLevel, "INFO");
});

test("parseArgument：空值、Surge 把默认值引号带进来的 \"\"值\"\" 写法、未替换的占位符", () => {
	const args = parseArgument('A=""""&B=""grok""&C="{{{C}}}"&D="  带空格  "&E=""');
	assert.equal(args.A, "");
	assert.equal(args.E, "");
	assert.equal(args.B, "grok");
	assert.equal(args.C, "");
	assert.equal(args.D, "带空格");
});

test("parseArgument：账号名模板里的单层花括号和中点不会被当成占位符", () => {
	assert.equal(parseArgument(argString({ AccountText: "{model} · {balance}" })).AccountText, "{model} · {balance}");
});

test("parseArgument：没有引号的写法、对象形式、空输入", () => {
	assert.deepEqual(parseArgument("Provider=grok&GrokKey=abc"), { Provider: "grok", GrokKey: "abc" });
	assert.deepEqual(parseArgument({ Provider: "grok", n: 5, x: null }), { Provider: "grok", n: "5", x: "" });
	assert.deepEqual(parseArgument(undefined), {});
	assert.deepEqual(parseArgument(""), {});
});

test("resolveProviderName：别名与不区分大小写，原型链名称不能蒙混", () => {
	assert.equal(resolveProviderName(" GPT "), "openai");
	assert.equal(resolveProviderName("xAI"), "grok");
	assert.equal(resolveProviderName("Anthropic"), "claude");
	assert.equal(resolveProviderName("custom"), "relay");
	assert.equal(resolveProviderName("中转"), "relay");
	assert.equal(resolveProviderName("constructor"), null);
	assert.equal(resolveProviderName("unknown"), null);
});

test("resolveConfig：默认 Grok，密钥必填，模型名留空用默认值", () => {
	const missing = resolveConfig({});
	assert.equal(missing.ok, false);
	assert.match(missing.error, /Grok 的密钥（GrokKey）没填/);
	assert.equal(missing.label, "Grok");
	assert.equal(missing.model, "grok-4");

	const cfg = resolveConfig({ GrokKey: "xai-123" });
	assert.equal(cfg.ok, true);
	assert.deepEqual([cfg.provider, cfg.format, cfg.baseURL, cfg.model, cfg.vision], ["grok", "openai", "https://api.x.ai/v1", "grok-4", true]);
	assert.equal(cfg.system, defaultSystemPrompt(false));
	assert.equal(cfg.timeout, 60);
	assert.equal(cfg.maxTokens, undefined);
	assert.equal(cfg.policy, undefined);
	assert.equal(cfg.image, null);
	assert.equal(cfg.accountText, DEFAULT_ACCOUNT_TEXT);

	assert.equal(resolveConfig({ GrokKey: "k", GrokModel: "grok-3" }).model, "grok-3");
});

test("resolveConfig：每家官方服务商的接口、格式、是否识图", () => {
	const table = {
		claude: ["anthropic", "https://api.anthropic.com/v1", true],
		openai: ["openai", "https://api.openai.com/v1", true],
		gemini: ["openai", "https://generativelanguage.googleapis.com/v1beta/openai", true],
		deepseek: ["openai", "https://api.deepseek.com/v1", false],
	};
	const keys = { claude: "ClaudeKey", openai: "OpenAIKey", gemini: "GeminiKey", deepseek: "DeepSeekKey" };
	for (const [provider, [format, baseURL, vision]] of Object.entries(table)) {
		const cfg = resolveConfig({ Provider: provider, [keys[provider]]: "k" });
		assert.deepEqual([cfg.ok, cfg.format, cfg.baseURL, cfg.vision], [true, format, baseURL, vision], provider);
	}
	assert.equal(resolveConfig({ Provider: "gpt", OpenAIKey: "k" }).provider, "openai");
});

test("resolveConfig：Provider 填错时给出可选项；密钥前面多写的 Bearer 会被去掉", () => {
	const bad = resolveConfig({ Provider: "bard" });
	assert.equal(bad.ok, false);
	assert.match(bad.error, /bard/);
	assert.match(bad.error, /grok、claude、openai、gemini、deepseek、relay/);
	assert.equal(resolveConfig({ GrokKey: "Bearer xai-1" }).key, "xai-1");
});

test("resolveConfig：中转的地址规范化、格式、可以不填密钥", () => {
	assert.equal(resolveConfig({ Provider: "relay", RelayURL: "https://api.example.com", RelayModel: "m" }).baseURL, "https://api.example.com/v1");
	assert.equal(resolveConfig({ Provider: "relay", RelayURL: "https://api.example.com/", RelayModel: "m" }).baseURL, "https://api.example.com/v1");
	assert.equal(resolveConfig({ Provider: "relay", RelayURL: "http://1.2.3.4:3100/v1/", RelayModel: "m" }).baseURL, "http://1.2.3.4:3100/v1");
	assert.equal(resolveConfig({ Provider: "relay", RelayURL: "https://x.com/api/paas/v4", RelayModel: "m" }).baseURL, "https://x.com/api/paas/v4");

	const ok = resolveConfig({ Provider: "relay", RelayURL: "https://api.example.com/v1", RelayModel: "gpt-4o" });
	assert.deepEqual([ok.ok, ok.key, ok.format, ok.site], [true, "", "openai", "https://api.example.com"]);
	assert.equal(resolveConfig({ Provider: "relay", RelayURL: "https://a.com", RelayModel: "m", RelayFormat: "Claude" }).format, "anthropic");

	assert.match(resolveConfig({ Provider: "relay", RelayModel: "m" }).error, /RelayURL/);
	assert.match(resolveConfig({ Provider: "relay", RelayURL: "example.com/v1", RelayModel: "m" }).error, /http/);
	assert.match(resolveConfig({ Provider: "relay", RelayURL: "https://a.com" }).error, /RelayModel/);
	assert.match(resolveConfig({ Provider: "relay", RelayURL: "https://a.com", RelayModel: "m", RelayFormat: "gemini" }).error, /RelayFormat/);
});

test("resolveConfig：超时限定在 10~110 秒，MaxTokens / Policy / SystemPrompt / AccountText", () => {
	const base = { GrokKey: "k" };
	assert.equal(resolveConfig({ ...base, Timeout: "5" }).timeout, 10);
	assert.equal(resolveConfig({ ...base, Timeout: "999" }).timeout, 110);
	assert.equal(resolveConfig({ ...base, Timeout: "abc" }).timeout, 60);
	assert.equal(resolveConfig({ ...base, Timeout: "90" }).timeout, 90);
	assert.equal(resolveConfig({ ...base, MaxTokens: "2048" }).maxTokens, 2048);
	assert.equal(resolveConfig({ ...base, MaxTokens: "-5" }).maxTokens, undefined);
	assert.equal(resolveConfig({ ...base, Policy: "我的节点" }).policy, "我的节点");
	assert.equal(resolveConfig({ ...base, SystemPrompt: "只说中文" }).system, "只说中文");
	assert.equal(resolveConfig({ ...base, AccountText: "{provider}" }).accountText, "{provider}");
});

test("画图配置：留空就是不画；各家的默认模型和额外参数；用的是对应那一家的密钥", () => {
	const chat = { GrokKey: "g", OpenAIKey: "o", GeminiKey: "m" };
	assert.equal(resolveConfig(chat).image, null);

	const grok = resolveConfig({ ...chat, ImageProvider: "grok" }).image;
	assert.deepEqual([grok.ok, grok.provider, grok.baseURL, grok.key, grok.model, grok.extra], [true, "grok", "https://api.x.ai/v1", "g", "grok-2-image", {}]);

	const gpt = resolveConfig({ ...chat, ImageProvider: "gpt" }).image;
	assert.deepEqual([gpt.provider, gpt.label, gpt.key, gpt.model, gpt.extra], ["openai", "GPT", "o", "gpt-image-1", { output_format: "jpeg" }]);
	assert.deepEqual(resolveConfig({ ...chat, ImageProvider: "openai", ImageModel: "dall-e-3" }).image.extra, {}, "dall-e-3 不认 output_format");

	const gemini = resolveConfig({ ...chat, ImageProvider: "gemini" }).image;
	assert.deepEqual([gemini.model, gemini.extra], ["imagen-3.0-generate-002", { response_format: "b64_json" }]);
});

test("画图配置：用中转画图时地址和模型名必填，密钥可以不填", () => {
	const chat = { GrokKey: "g" };
	const ok = resolveConfig({ ...chat, ImageProvider: "relay", RelayURL: "https://img.example.com", ImageModel: "flux" }).image;
	assert.deepEqual([ok.ok, ok.baseURL, ok.key, ok.model], [true, "https://img.example.com/v1", "", "flux"]);
	assert.match(resolveConfig({ ...chat, ImageProvider: "relay", ImageModel: "flux" }).image.error, /RelayURL/);
	assert.match(resolveConfig({ ...chat, ImageProvider: "relay", RelayURL: "https://img.example.com" }).image.error, /ImageModel/);
});

test("画图配置有问题时不影响对话，只在 image 里说明原因", () => {
	const noKey = resolveConfig({ GrokKey: "g", ImageProvider: "openai" });
	assert.equal(noKey.ok, true);
	assert.deepEqual([noKey.image.ok, noKey.image.label], [false, "GPT"]);
	assert.match(noKey.image.error, /OpenAIKey/);
	const unknown = resolveConfig({ GrokKey: "g", ImageProvider: "claude" }).image;
	assert.equal(unknown.ok, false);
	assert.match(unknown.error, /claude/);
	assert.match(unknown.error, /grok、openai、gemini、relay/);
	assert.equal(resolveConfig({ GrokKey: "g", ImageProvider: "deepseek" }).image.ok, false);
});

test("内置系统提示词：只有画图配好了才会要求模型调用画图工具；视频一律说明做不了", () => {
	const canDraw = defaultSystemPrompt(true);
	const cannot = defaultSystemPrompt(false);
	assert.match(canDraw, /generate_image/);
	assert.doesNotMatch(cannot, /generate_image/);
	assert.match(cannot, /不能直接画图/);
	for (const prompt of [canDraw, cannot]) {
		assert.match(prompt, /视频/);
		assert.match(prompt, /不要使用 emoji/);
	}
	assert.equal(resolveConfig({ GrokKey: "g", ImageProvider: "grok" }).system, canDraw);
	assert.equal(resolveConfig({ GrokKey: "g", ImageProvider: "openai" }).system, cannot, "画图没配好时按不能画图处理");
});

test("maskKey：只露出头尾，太短就不露", () => {
	assert.equal(maskKey("xai-abcdefghijklmnop"), "xai-…mnop");
	assert.equal(maskKey("short"), "已填写");
});

test("内置系统提示词说明了「问千问」「让千问」只是唤起方式，不是要模型去问别人", () => {
	for (const canDraw of [true, false]) assert.match(defaultSystemPrompt(canDraw), /问千问.*这只是唤起方式/);
});

test("内置系统提示词要求日期、星期、时间类的问题以「当前时间」为准", () => {
	for (const canDraw of [true, false]) assert.match(defaultSystemPrompt(canDraw), /以系统提示最后给出的「当前时间」为准/);
});

test("resolveImageConfig：只看绘图配置，对话配置没配好也能得到结果；没选绘图服务商是 null", () => {
	assert.equal(resolveImageConfig({}), null);
	assert.equal(resolveImageConfig({ ImageProvider: "" }), null);
	assert.deepEqual(resolveImageConfig({ ImageProvider: "grok", GrokKey: "xai-abcdefghijkl" }), resolveConfig({ GrokKey: "xai-abcdefghijkl", ImageProvider: "grok" }).image);
	assert.deepEqual(resolveImageConfig({ ImageProvider: "openai" }), { ok: false, error: "GPT 的密钥（OpenAIKey）没填，画图要用它。", label: "GPT" });
	assert.match(resolveImageConfig({ ImageProvider: "claude" }).error, /ImageProvider 填得不对/);
	// 对话配置没配好（默认的 Grok 没有密钥）时，resolveConfig 拿不到 image，这个函数可以
	const args = { ImageProvider: "relay", RelayURL: "https://a.com", ImageModel: "i" };
	assert.equal(resolveConfig(args).image, undefined);
	assert.equal(resolveImageConfig(args).ok, true);
});

test("normalizeRelayURL、TIMEOUT、IMAGE_PROVIDERS：设置面板的校验规则和配置共用同一份", () => {
	assert.equal(normalizeRelayURL("https://a.com/"), "https://a.com/v1");
	assert.equal(normalizeRelayURL("https://a.com/v1/"), "https://a.com/v1");
	assert.equal(normalizeRelayURL("a.com"), "");
	assert.deepEqual(TIMEOUT, { default: 60, min: 10, max: 110 });
	assert.deepEqual(IMAGE_PROVIDERS, ["grok", "openai", "gemini", "relay"]);
});

test("创作提示词：不填用内置的，填了用填的；和对话的系统提示词互不影响", () => {
	assert.equal(resolveConfig({ GrokKey: "k" }).composePrompt, DEFAULT_COMPOSE_PROMPT);
	assert.equal(resolveConfig({ GrokKey: "k", ComposePrompt: "" }).composePrompt, DEFAULT_COMPOSE_PROMPT);
	assert.equal(resolveConfig({ GrokKey: "k", ComposePrompt: "你是写文言文的先生。" }).composePrompt, "你是写文言文的先生。");

	const onlySystem = resolveConfig({ GrokKey: "k", SystemPrompt: "对话提示词" });
	assert.deepEqual([onlySystem.system, onlySystem.composePrompt], ["对话提示词", DEFAULT_COMPOSE_PROMPT]);
	const onlyCompose = resolveConfig({ GrokKey: "k", ComposePrompt: "创作提示词" });
	assert.deepEqual([onlyCompose.system, onlyCompose.composePrompt], [defaultSystemPrompt(false), "创作提示词"]);
});

test("创作提示词：从模块参数里读出来，引号包着、两端有空白也行", () => {
	const args = parseArgument(argString({ Provider: "grok", GrokKey: "k", ComposePrompt: "  你是写手，写短一点 & 别啰嗦  " }));
	assert.equal(resolveConfig(args).composePrompt, "你是写手，写短一点 & 别啰嗦");
});

test("视觉智能提示词：不填用内置的，填了用填的；和对话、创作的提示词互不影响", () => {
	assert.equal(resolveConfig({ GrokKey: "k" }).visionPrompt, DEFAULT_VISION_PROMPT);
	assert.equal(resolveConfig({ GrokKey: "k", VisionPrompt: "" }).visionPrompt, DEFAULT_VISION_PROMPT);
	const custom = resolveConfig({ GrokKey: "k", VisionPrompt: "你是识图专家" });
	assert.deepEqual([custom.visionPrompt, custom.system, custom.composePrompt], ["你是识图专家", defaultSystemPrompt(false), DEFAULT_COMPOSE_PROMPT]);
	const other = resolveConfig({ GrokKey: "k", SystemPrompt: "S", ComposePrompt: "C" });
	assert.equal(other.visionPrompt, DEFAULT_VISION_PROMPT);
});
