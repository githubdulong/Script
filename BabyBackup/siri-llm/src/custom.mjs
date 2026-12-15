/**
 * 自定义服务商：除了内置的几家，还可以在设置面板里添加任意多份，每份有自己的名字、接口格式、地址、密钥、模型，
 * 以及 User-Agent、额外请求头、额外请求体参数这些高级选项。
 *
 * 它们和别的设置一样，是「名称 → 文字」的键值，存在面板的设置里（见 settings.mjs）：
 *   CustomIds             有哪些自定义服务商，用逗号隔开的编号，如 "ab12cd,x9y8z7"（也是显示的顺序）
 *   Custom_<编号>_<项>    这一份的各个设置，项见 CUSTOM_FIELDS
 *   Provider              选用某一份时填 custom:<编号>
 * 这样「用还没保存的设置测试」「先试后存」对它们同样有效，面板的草稿机制也不用为它们另写一套。
 * 它们没有对应的模块参数（JSON、多行文字放不进 Surge 的参数框）。
 */

import { normalizeAzureURL, normalizeRelayURL } from "./urls.mjs";

export const CUSTOM_PREFIX = "custom:";
/** 最多添加多少份 */
export const MAX_CUSTOM = 20;
/** 编号：小写字母和数字 */
const ID = /^[a-z0-9]{3,12}$/;

/** 每份自定义服务商有哪些设置项 */
export const CUSTOM_FIELDS = ["Name", "Format", "URL", "Key", "Model", "Vision", "UserAgent", "Headers", "Body", "TokensField"];
const FIELD_NAME = new RegExp(`^Custom_([a-z0-9]{3,12})_(${CUSTOM_FIELDS.join("|")})$`);

/**
 * 接口格式。label 是面板里显示的名字；其余是面板里的填写提示：地址框的示例、模型一栏叫什么、底部的说明。
 * 说明一句一行（面板里按换行显示）。
 */
export const FORMATS = [
	{
		id: "openai",
		label: "OpenAI 兼容",
		urlPlaceholder: "https://example.com/v1",
		modelTitle: "模型",
		note: "请求发到 /chat/completions，绝大多数服务都是这种格式。\n地址写到 /v1 为止，只写域名会自动补上 /v1。\n自己搭的服务不需要密钥时，密钥可以留空。",
	},
	{
		id: "responses",
		label: "OpenAI Responses",
		urlPlaceholder: "https://api.openai.com/v1",
		modelTitle: "模型",
		note: "请求发到 /responses，适合只提供这个接口的服务。\n地址写到 /v1 为止，只写域名会自动补上 /v1。\n不会让服务商保存对话（store 固定为 false）。",
	},
	{
		id: "anthropic",
		label: "Claude 格式",
		urlPlaceholder: "https://example.com/v1",
		modelTitle: "模型",
		note: "请求发到 /messages，同时带上 x-api-key 和 Authorization 两种认证头。\n地址写到 /v1 为止，只写域名会自动补上 /v1。",
	},
	{
		id: "azure",
		label: "Azure OpenAI",
		urlPlaceholder: "https://资源名.openai.azure.com",
		modelTitle: "部署名",
		note: "地址写资源地址，后面可以加 ?api-version=…，不加就用 2024-10-21。\n这里填的是部署名称，不是模型名。\nAzure 没法列出部署，所以没有「选择」。",
	},
];
const FORMAT_IDS = FORMATS.map(item => item.id);

/** 添加服务商时可以套用的模板。地址是各家官方文档里的接口前缀；本机服务的地址要自己换成电脑的局域网地址 */
export const TEMPLATES = [
	{ id: "blank-openai", group: "通用", name: "OpenAI 兼容", format: "openai", url: "", note: "自己填地址，大多数服务都能用" },
	{ id: "blank-claude", group: "通用", name: "Claude 格式", format: "anthropic", url: "", note: "提供 /messages 接口的服务" },
	{ id: "openai-responses", group: "通用", name: "OpenAI Responses", format: "responses", url: "https://api.openai.com/v1", note: "走 /responses 接口" },
	{ id: "azure", group: "通用", name: "Azure OpenAI", format: "azure", url: "", note: "地址是 https://资源名.openai.azure.com，模型处填部署名" },
	{ id: "openrouter", group: "常用服务", name: "OpenRouter", format: "openai", url: "https://openrouter.ai/api/v1", note: "一个密钥用很多家的模型" },
	{ id: "siliconflow", group: "常用服务", name: "硅基流动", format: "openai", url: "https://api.siliconflow.cn/v1", note: "国内，开源模型多" },
	{ id: "dashscope", group: "常用服务", name: "通义千问（百炼）", format: "openai", url: "https://dashscope.aliyuncs.com/compatible-mode/v1", note: "阿里云百炼的兼容模式" },
	{ id: "moonshot", group: "常用服务", name: "Kimi（月之暗面）", format: "openai", url: "https://api.moonshot.cn/v1", note: "国内" },
	{ id: "zhipu", group: "常用服务", name: "智谱 GLM", format: "openai", url: "https://open.bigmodel.cn/api/paas/v4", note: "国内" },
	{ id: "volcengine", group: "常用服务", name: "火山方舟（豆包）", format: "openai", url: "https://ark.cn-beijing.volces.com/api/v3", note: "模型处填模型名或接入点 ID" },
	{ id: "minimax", group: "常用服务", name: "MiniMax（Claude 格式）", format: "anthropic", url: "https://api.minimax.cn/anthropic/v1", note: "国内，用 Claude 格式" },
	{ id: "mistral", group: "常用服务", name: "Mistral", format: "openai", url: "https://api.mistral.ai/v1", note: "" },
	{ id: "groq", group: "常用服务", name: "Groq", format: "openai", url: "https://api.groq.com/openai/v1", note: "速度很快" },
	{ id: "together", group: "常用服务", name: "Together AI", format: "openai", url: "https://api.together.xyz/v1", note: "" },
	{ id: "fireworks", group: "常用服务", name: "Fireworks AI", format: "openai", url: "https://api.fireworks.ai/inference/v1", note: "" },
	{ id: "cerebras", group: "常用服务", name: "Cerebras", format: "openai", url: "https://api.cerebras.ai/v1", note: "速度很快" },
	{ id: "nvidia", group: "常用服务", name: "NVIDIA NIM", format: "openai", url: "https://integrate.api.nvidia.com/v1", note: "" },
	{ id: "huggingface", group: "常用服务", name: "Hugging Face", format: "openai", url: "https://router.huggingface.co/v1", note: "" },
	{ id: "modelscope", group: "常用服务", name: "魔搭 ModelScope", format: "openai", url: "https://api-inference.modelscope.cn/v1", note: "国内" },
	{ id: "ollama", group: "本机", name: "Ollama", format: "openai", url: "", note: "地址填 http://电脑的局域网地址:11434/v1，不需要密钥" },
	{ id: "lmstudio", group: "本机", name: "LM Studio", format: "openai", url: "", note: "地址填 http://电脑的局域网地址:1234/v1，不需要密钥" },
];

export const customName = (id, field) => `Custom_${id}_${field}`;

/**
 * 拆开一个设置项的名字。
 * @param {string} name 如 Custom_ab12cd_URL
 * @returns {{id:string,field:string}|null} 不是自定义服务商的设置项时返回 null
 */
export function parseCustomName(name) {
	const match = FIELD_NAME.exec(name);
	return match ? { id: match[1], field: match[2] } : null;
}

/**
 * 有哪些自定义服务商：按 CustomIds 里的顺序，去重，认不得的编号忽略，最多 MAX_CUSTOM 份。
 * @param {unknown} raw CustomIds 的值
 * @returns {string[]} 编号
 */
export function parseIds(raw) {
	const ids = String(raw ?? "")
		.split(",")
		.map(item => item.trim().toLowerCase())
		.filter(item => ID.test(item));
	return [...new Set(ids)].slice(0, MAX_CUSTOM);
}

export const isCustomId = id => ID.test(id);
export const customProviderId = id => `${CUSTOM_PREFIX}${id}`;

/**
 * 从 Provider 的值里取出自定义服务商的编号。
 * @param {unknown} value 如 custom:ab12cd
 * @returns {string|null} 编号；不是自定义服务商时返回 null
 */
export function parseProviderId(value) {
	const text = String(value ?? "")
		.trim()
		.toLowerCase();
	return text.startsWith(CUSTOM_PREFIX) && ID.test(text.slice(CUSTOM_PREFIX.length)) ? text.slice(CUSTOM_PREFIX.length) : null;
}

/** 请求头的名字：HTTP 允许的字符 */
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
/** 这几个头由程序自己管，不让改 */
const RESERVED_HEADERS = ["host", "content-length", "transfer-encoding", "connection"];
const HEADER_LIMIT = { count: 10, name: 60, value: 400 };
const BODY_LIMIT = 4000;
const UNSAFE_KEYS = ["__proto__", "constructor", "prototype"];

/**
 * 整理「额外请求头」：一行一个，写成「名称: 值」，空行忽略。值只能是英文和符号（请求头里不能有中文）。
 * @param {string} raw 用户填的多行文字
 * @returns {{ok:true,value:Record<string,string>}|{ok:false,error:string}} 整理后的请求头，或给用户看的错误说明
 */
export function parseHeaders(raw) {
	const value = {};
	const lines = String(raw ?? "")
		.split(/\r?\n/)
		.map((line, index) => ({ line: line.trim(), number: index + 1 }))
		.filter(item => item.line);
	if (lines.length > HEADER_LIMIT.count) return { ok: false, error: `额外请求头最多 ${HEADER_LIMIT.count} 行。` };
	for (const { line, number } of lines) {
		const cut = line.indexOf(":");
		if (cut <= 0) return { ok: false, error: `额外请求头第 ${number} 行要写成「名称: 值」。` };
		const name = line.slice(0, cut).trim();
		const content = line.slice(cut + 1).trim();
		if (!HEADER_NAME.test(name) || name.length > HEADER_LIMIT.name) return { ok: false, error: `额外请求头第 ${number} 行的名称不对，只能用英文字母、数字和 -。` };
		if (RESERVED_HEADERS.includes(name.toLowerCase())) return { ok: false, error: `额外请求头不能设置 ${name}。` };
		if (!/^[\x20-\x7e]*$/.test(content) || content.length > HEADER_LIMIT.value) return { ok: false, error: `额外请求头第 ${number} 行的值只能是英文和符号，最多 ${HEADER_LIMIT.value} 个字。` };
		value[name] = content;
	}
	return { ok: true, value };
}

/**
 * 整理「额外请求体参数」：一个 JSON 对象，发请求时合并进请求体（同名的以这里为准）。
 * @param {string} raw 用户填的 JSON 文字，留空表示没有
 * @returns {{ok:true,value:Record<string,unknown>}|{ok:false,error:string}} 解析后的对象，或给用户看的错误说明
 */
export function parseBody(raw) {
	const text = String(raw ?? "").trim();
	if (!text) return { ok: true, value: {} };
	if (text.length > BODY_LIMIT) return { ok: false, error: `额外请求体参数太长了，最多 ${BODY_LIMIT} 个字。` };
	let value;
	try {
		value = JSON.parse(text);
	} catch {
		return { ok: false, error: '额外请求体参数要写成 JSON 对象，例如 {"enable_thinking": false}。' };
	}
	if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: '额外请求体参数要写成 JSON 对象，例如 {"enable_thinking": false}。' };
	const unsafe = Object.keys(value).find(key => UNSAFE_KEYS.includes(key));
	return unsafe ? { ok: false, error: `额外请求体参数里不能用 ${unsafe}。` } : { ok: true, value };
}

/** 识图能力的三种取值：自动（按「能」处理）、能、不能 */
export const VISION_MODES = ["auto", "yes", "no"];
/** 回答长度用哪个字段：空表示按接口格式的默认（max_tokens） */
export const TOKEN_FIELDS = ["max_tokens", "max_completion_tokens"];

/**
 * 读出一份自定义服务商的全部设置，缺的项用默认值；不合规矩的请求头和请求体参数当作没有（保存时已经校验过，这里只是兜底）。
 * @param {Record<string, string>} args 当前生效的参数
 * @param {string} id 编号
 * @returns {{id:string,exists:boolean,name:string,format:string,url:string,key:string,model:string,vision:string,userAgent:string,headers:Record<string,string>,body:Record<string,unknown>,tokensField:string}} 这一份的设置；exists 表示 CustomIds 里有没有它
 */
export function readCustom(args, id) {
	const text = field => String(args[customName(id, field)] ?? "").trim();
	const headers = parseHeaders(args[customName(id, "Headers")]);
	const body = parseBody(args[customName(id, "Body")]);
	return {
		id,
		exists: parseIds(args.CustomIds).includes(id),
		name: text("Name") || "未命名服务商",
		format: FORMAT_IDS.includes(text("Format")) ? text("Format") : "openai",
		url: text("URL"),
		key: text("Key").replace(/^Bearer\s+/i, ""),
		model: text("Model"),
		vision: VISION_MODES.includes(text("Vision")) ? text("Vision") : "auto",
		userAgent: text("UserAgent"),
		headers: headers.ok ? headers.value : {},
		body: body.ok ? body.value : {},
		tokensField: TOKEN_FIELDS.includes(text("TokensField")) ? text("TokensField") : "",
	};
}

/**
 * 把一份自定义服务商整理成 resolveConfig 要的那几项（地址、格式、模型……）。
 * @param {Record<string, string>} args 当前生效的参数
 * @param {string} id 编号
 * @returns {{ok:true,provider:string,label:string,format:string,baseURL:string,apiVersion?:string,key:string,model:string,vision:boolean,site:string,maxTokensField?:string,userAgent?:string,headers?:object,body?:object,thirdParty:true}|{ok:false,error:string,provider:string,label:string,model:string}} 成功时的配置，或失败的原因
 */
export function resolveCustom(args, id) {
	const profile = readCustom(args, id);
	const provider = customProviderId(id);
	const failed = error => ({ ok: false, error, provider, label: profile.exists ? profile.name : "自定义服务商", model: profile.model });
	if (!profile.exists) return failed("找不到这个自定义服务商，可能已经删掉了。请在设置面板的「模型」页重新选一家。");
	const azure = profile.format === "azure";
	const target = azure ? normalizeAzureURL(profile.url) : { baseURL: normalizeRelayURL(profile.url), apiVersion: undefined };
	if (!target?.baseURL) return failed(`${profile.name} 的地址没填，或不是以 http:// 或 https:// 开头。`);
	if (!profile.model) return failed(`${profile.name} 的${azure ? "部署名" : "模型名称"}没填。`);
	const filled = value => (Object.keys(value).length > 0 ? value : undefined);
	return {
		ok: true,
		provider,
		label: profile.name,
		format: profile.format,
		baseURL: target.baseURL,
		...(target.apiVersion && { apiVersion: target.apiVersion }),
		key: profile.key,
		model: profile.model,
		vision: profile.vision !== "no",
		site: /^https?:\/\/[^/]+/i.exec(target.baseURL)?.[0] ?? "",
		maxTokensField: profile.tokensField || undefined,
		userAgent: profile.userAgent || undefined,
		headers: filled(profile.headers),
		body: filled(profile.body),
		thirdParty: true,
	};
}
