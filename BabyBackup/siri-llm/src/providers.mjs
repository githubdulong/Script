import { customProviderId, parseProviderId } from "./custom.mjs";

/**
 * 内置服务商表。想再兼容一家，在这里加一行即可（OpenAI 兼容的也可以直接用 relay）。
 *
 * - format "openai"：OpenAI 兼容接口（/chat/completions），绝大多数服务商都是这种
 * - format "anthropic"：Claude 的 Messages 接口（/messages）
 * - arg：模块参数的前缀，如 Grok → GrokKey / GrokModel
 * - vision：模型能否看图。为 false 时，图片会先被换成一句文字说明，避免模型瞎编
 * - site：响应里 continue_url 指向的网页（继续对话的入口）
 * - maxTokensField：设置「最多生成多少 token」时用的字段名，默认 max_tokens
 * - image：这家有 OpenAI 风格的画图接口（/images/generations）。model 是默认模型名，
 *   body(model) 返回各家需要额外带的参数。画图和对话共用同一家的密钥
 * - thirdParty：第三方中转（不是官方服务）。Claude 格式时认证头两种都带，见 llm.mjs 的 authHeaders
 *
 * 除了这里的内置服务商，还可以在设置面板里添加自定义服务商（见 custom.mjs），Provider 填 custom:<编号>。
 */
export const PROVIDERS = {
	grok: {
		label: "Grok",
		arg: "Grok",
		format: "openai",
		baseURL: "https://api.x.ai/v1",
		model: "grok-4",
		vision: true,
		site: "https://grok.com",
		image: { model: "grok-2-image" },
	},
	claude: { label: "Claude", arg: "Claude", format: "anthropic", baseURL: "https://api.anthropic.com/v1", model: "claude-sonnet-5-5", vision: true, site: "https://claude.ai" },
	openai: {
		label: "GPT",
		arg: "OpenAI",
		format: "openai",
		baseURL: "https://api.openai.com/v1",
		model: "gpt-5",
		vision: true,
		site: "https://chatgpt.com",
		maxTokensField: "max_completion_tokens",
		// gpt-image 系列默认返回很大的 PNG，改成 JPEG 才放得进 Surge 的本地存储
		image: { model: "gpt-image-1", body: model => (model.startsWith("gpt-image") ? { output_format: "jpeg" } : {}) },
	},
	gemini: {
		label: "Gemini",
		arg: "Gemini",
		format: "openai",
		baseURL: "https://generativelanguage.googleapis.com/v1beta/openai",
		model: "gemini-2.5-flash",
		vision: true,
		site: "https://gemini.google.com",
		image: { model: "imagen-3.0-generate-002", body: model => (/^imagen/i.test(model) ? { response_format: "b64_json" } : {}) },
	},
	deepseek: { label: "DeepSeek", arg: "DeepSeek", format: "openai", baseURL: "https://api.deepseek.com/v1", model: "deepseek-chat", vision: false, site: "https://chat.deepseek.com" },
	// 地址、格式、模型名都由用户在模块参数里填
	relay: { label: "中转", arg: "Relay", format: "openai", baseURL: "", model: "", vision: true, site: "", image: { model: "" }, thirdParty: true },
};

/** 没填 Provider 时用哪一家 */
export const DEFAULT_PROVIDER = "grok";

/** 常见的别名 */
const ALIASES = { xai: "grok", anthropic: "claude", gpt: "openai", chatgpt: "openai", google: "gemini", custom: "relay", 中转: "relay" };

/**
 * 把用户填的服务商名字规范成内置名称，或者 custom:<编号>（自定义服务商，在不在由 resolveConfig 再查）。
 * @param {string} value 用户填写的值，不区分大小写
 * @returns {string|null} 内置名称或 custom:<编号>；不认识时返回 null
 */
export function resolveProviderName(value) {
	const name = String(value ?? "")
		.trim()
		.toLowerCase();
	const custom = parseProviderId(name);
	if (custom) return customProviderId(custom);
	const resolved = Object.hasOwn(ALIASES, name) ? ALIASES[name] : name;
	return Object.hasOwn(PROVIDERS, resolved) ? resolved : null;
}
