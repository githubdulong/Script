import { USER_AGENT } from "./constants.mjs";
import { fetch } from "./deps.mjs";
import { headerOf } from "./headers.mjs";
import { describeNow } from "./now.mjs";
import { CLAUDE_OAUTH_BETA, getAccessToken, randomUuid, refreshOAuth } from "./oauth.mjs";
import { DEFAULT_AZURE_VERSION } from "./urls.mjs";

export const ANTHROPIC_VERSION = "2023-06-01";
/** Claude 必须带 max_tokens；用户没填时用这个值。Sonnet 5.5 默认会先思考，思考也占这份额度，太小会把回答挤没 */
const ANTHROPIC_DEFAULT_MAX_TOKENS = 16000;

/** 模型服务返回的错误。message 是可以直接给用户看的中文，status 是 HTTP 状态码（网络层面的失败没有） */
export class UpstreamError extends Error {
	constructor(message, status) {
		super(message);
		this.name = "UpstreamError";
		this.status = status;
	}
}

/**
 * 判断这个错误是不是「模型 / 中转不支持工具调用」。是的话可以去掉工具再试一次。
 * 正则里的「工具」用 Unicode 转义写，保证打包后的脚本全是 ASCII。
 * @param {unknown} error 捕获到的错误
 * @returns {boolean} 是否应该改用不带工具的请求重试
 */
export const toolsRejected = error => error instanceof UpstreamError && [400, 404, 422].includes(error.status) && /tool|function|\u5de5\u5177/i.test(error.message);

/**
 * \u5224\u65ad\u8fd9\u4e2a\u9519\u8bef\u662f\u4e0d\u662f\u300c\u6a21\u578b\u4e0d\u63a5\u53d7\u56fe\u7247\u300d\uff08\u6587\u5b57\u6a21\u578b\u6536\u5230\u56fe\u7247\u65f6\uff0c\u670d\u52a1\u5546\u901a\u5e38\u56de 400 / 415 / 422 \u5e76\u63d0\u5230 image\uff09\u3002
 * \u7528\u6765\u5728\u5931\u8d25\u8bf4\u660e\u91cc\u63d0\u9192\u7528\u6237\uff1a\u8fd9\u4e2a\u6a21\u578b\u53ef\u80fd\u4e0d\u80fd\u8bc6\u56fe\u3002\u6b63\u5219\u91cc\u7684\u300c\u56fe\u300d\u7528 Unicode \u8f6c\u4e49\u5199\uff0c\u4fdd\u8bc1\u6253\u5305\u540e\u7684\u811a\u672c\u5168\u662f ASCII\u3002
 * @param {unknown} error \u6355\u83b7\u5230\u7684\u9519\u8bef
 * @returns {boolean} \u662f\u4e0d\u662f\u56fe\u7247\u88ab\u62d2\u7edd\u4e86
 */
export const imageRejected = error => error instanceof UpstreamError && [400, 415, 422].includes(error.status) && /image|vision|multimodal|multi-modal|input_image|\u56fe/i.test(error.message);

/**
 * 网络请求失败时，把错误变成一句话（Surge 的 $httpClient 回调给的错误可能是字符串）。
 * @param {unknown} error 捕获到的错误
 * @returns {string} 错误说明
 */
export const failureText = error => (typeof error === "string" ? error : (error?.message ?? String(error)));

/** 连接被对方断开一类的瞬时错误（不含超时）：多半是复用了已经失效的空闲连接，重发一次就能通 */
const DROPPED = /\bEOF\b|connection reset|broken pipe|socket hang up|stream closed|unexpected end/i;
/** 剩下的时间不到这么多秒，就不重发了 */
const MIN_RETRY_SECONDS = 10;

/**
 * 发请求。连接被对方断开、剩下的时间又够用时，自动重发一次（重发的超时是剩下的时间）。
 * 不加 Connection: close：上游走 HTTP/2 时这是非法的头，而断掉的连接本来就已经被连接池丢掉了。
 * @param {object} request 交给 fetch 的请求，timeout 单位是秒
 * @param {() => number} [now] 当前毫秒时间，供测试注入
 * @returns {Promise<object>} 响应
 */
export async function fetchWithRetry(request, now = Date.now) {
	const started = now();
	try {
		return await fetch(request);
	} catch (error) {
		const left = Math.floor(((Number(request.timeout) || 0) * 1000 - (now() - started)) / 1000);
		if (!DROPPED.test(failureText(error)) || left < MIN_RETRY_SECONDS) throw error;
		return fetch({ ...request, timeout: left });
	}
}

/**
 * 拼出接口地址。用户已经写到完整接口（以 path 结尾）时原样使用。
 * @param {string} baseURL 接口前缀，如 https://api.x.ai/v1
 * @param {string} path 接口路径，如 /chat/completions
 * @returns {string} 完整地址
 */
export function endpoint(baseURL, path) {
	const base = baseURL.trim().replace(/\/+$/, "");
	return base.endsWith(path) ? base : `${base}${path}`;
}

/**
 * 接口前缀。用户有时会把完整的接口地址（…/chat/completions、…/messages 或 …/responses）填进来，去掉末尾的接口路径，剩下的就是前缀。
 * @param {string} baseURL 用户填写的地址
 * @returns {string} 前缀，如 https://api.x.ai/v1
 */
export const apiRoot = baseURL => baseURL.trim().replace(/\/+$/, "").replace(/\/(?:chat\/completions|messages|responses)$/, "");

/**
 * 各家的认证请求头。Claude 格式用 x-api-key；第三方中转（中转和自定义服务商）对 Claude 格式的认证方式不一，两种都带上；
 * Azure OpenAI 用 api-key；其余用 Authorization: Bearer。
 * 订阅登录（cfg.auth === "oauth"）用 access token：Claude 只带 Bearer 和 OAuth beta 头（不带 x-api-key）；
 * ChatGPT 带 Bearer、账号编号和 Codex 接口要求的几个头。
 * @param {{format:string,provider:string,key:string,thirdParty?:boolean,auth?:string,oauthProvider?:string,accessToken?:string,accountId?:string}} cfg 配置
 * @returns {Record<string, string>} 请求头（没有密钥时只有版本头或为空）
 */
export function authHeaders(cfg) {
	if (cfg.auth === "oauth") {
		if (cfg.oauthProvider === "claude") {
			return {
				"anthropic-version": ANTHROPIC_VERSION,
				"anthropic-beta": CLAUDE_OAUTH_BETA,
				...(cfg.accessToken && { Authorization: `Bearer ${cfg.accessToken}` }),
			};
		}
		if (cfg.oauthProvider === "openai") {
			return {
				...(cfg.accessToken && { Authorization: `Bearer ${cfg.accessToken}` }),
				...(cfg.accountId && { "chatgpt-account-id": cfg.accountId }),
				"OpenAI-Beta": "responses=experimental",
				originator: "codex_cli_rs",
			};
		}
	}
	if (cfg.format === "anthropic") {
		const headers = { "anthropic-version": ANTHROPIC_VERSION };
		if (cfg.key) {
			headers["x-api-key"] = cfg.key;
			if (cfg.thirdParty || cfg.provider === "relay") headers.Authorization = `Bearer ${cfg.key}`;
		}
		return headers;
	}
	if (cfg.format === "azure") return cfg.key ? { "api-key": cfg.key } : {};
	return cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {};
}

/**
 * 合并请求头：后面的覆盖前面的，名字不分大小写（HTTP 的头名不区分大小写，同一个头出现两次会出乱子）。
 * @param {Record<string, string>} base 原有的请求头
 * @param {Record<string, string>|undefined} extra 要加上、或者换掉的请求头
 * @returns {Record<string, string>} 合并后的请求头
 */
export function mergeHeaders(base, extra) {
	const result = { ...base };
	for (const [name, value] of Object.entries(extra ?? {})) {
		for (const existing of Object.keys(result)) if (existing.toLowerCase() === name.toLowerCase()) delete result[existing];
		result[name] = value;
	}
	return result;
}

/**
 * 发给服务商的请求头：默认的头 + 认证 + 用户在自定义服务商里加的头（User-Agent 用用户指定的）。
 * @param {object} cfg 配置（来自 resolveConfig，或画图 / 列模型用的同形配置）
 * @param {Record<string, string>} [defaults] 这类请求自己要带的头，如 Content-Type
 * @returns {Record<string, string>} 请求头
 */
export const requestHeaders = (cfg, defaults = {}) => mergeHeaders({ ...defaults, Accept: "application/json", "User-Agent": cfg.userAgent || USER_AGENT, ...authHeaders(cfg) }, cfg.headers);

/**
 * 内部 parts → OpenAI content。没有图片时压成字符串，兼容最广的 OpenAI 兼容服务。
 * @param {object[]} parts 内部消息片段
 * @returns {string|object[]} 字符串或 content 数组
 */
function openAIContent(parts) {
	if (parts.every(p => p.type === "text")) return parts.map(p => p.text).join("\n");
	return parts.map(p => (p.type === "text" ? { type: "text", text: p.text } : { type: "image_url", image_url: { url: `data:${p.mime};base64,${p.data}` } }));
}

/**
 * 内部 part → Anthropic content block。
 * @param {object} part 内部消息片段
 * @returns {object} text 或 image block
 */
const anthropicBlock = part => (part.type === "text" ? { type: "text", text: part.text } : { type: "image", source: { type: "base64", media_type: part.mime, data: part.data } });

/**
 * 内部 part → OpenAI Responses 的 content。用户的文字是 input_text、图片是 input_image，助手说过的话是 output_text。
 * @param {string} role 这条消息是谁说的
 * @param {object} part 内部消息片段
 * @returns {object} input_text / output_text / input_image
 */
const responsesPart = (role, part) => (part.type === "text" ? { type: role === "assistant" ? "output_text" : "input_text", text: part.text } : { type: "input_image", image_url: `data:${part.mime};base64,${part.data}` });

/**
 * Azure OpenAI 的接口地址：{资源地址}/openai/deployments/{部署名}{接口}?api-version=…
 * @param {{baseURL:string,model:string,apiVersion?:string}} cfg 配置（model 填的是部署名）
 * @param {string} path 接口路径，如 /chat/completions
 * @returns {string} 完整地址
 */
const azureEndpoint = (cfg, path) => `${cfg.baseURL.replace(/\/+$/, "")}/openai/deployments/${encodeURIComponent(cfg.model)}${path}?api-version=${encodeURIComponent(cfg.apiVersion ?? DEFAULT_AZURE_VERSION)}`;

/**
 * 按配置构造发给模型的请求（非流式：Surge 脚本只能等完整结果再一次性返回给 Siri）。
 * 接口格式有四种：openai（/chat/completions）、responses（/responses）、anthropic（/messages）、azure（Azure OpenAI 的部署地址）。
 * 自定义服务商里填的「额外请求头」「额外请求体参数」最后合并进去，同名的以用户填的为准。
 * @param {object} cfg resolveConfig 的成功结果
 * @param {string} system 系统提示词
 * @param {{role:string,parts:object[]}[]} messages 内部消息
 * @param {{maxTokens?:number,tools?:{name:string,description:string,parameters:object}[]}} [options] maxTokens 覆盖 cfg.maxTokens；tools 是可以让模型调用的工具
 * @returns {{url:string,headers:Record<string,string>,body:string}} 请求
 */
export function buildRequest(cfg, system, messages, { maxTokens = cfg.maxTokens, tools } = {}) {
	const headers = requestHeaders(cfg, { "Content-Type": "application/json" });
	const finish = (url, body) => ({ url, headers, body: JSON.stringify({ ...body, ...cfg.body }) });
	if (cfg.format === "codex") {
		// ChatGPT 订阅的 Codex 接口：Responses 格式，只支持流式；session_id 每次请求随机生成
		headers.Accept = "text/event-stream";
		headers.session_id = cfg.sessionId || randomUuid();
		const body = {
			model: cfg.model,
			instructions: system,
			input: messages.map(message => ({ type: "message", role: message.role === "assistant" ? "assistant" : "user", content: message.parts.map(part => responsesPart(message.role, part)) })),
			store: false,
			stream: true,
			reasoning: { effort: "medium" },
		};
		if (tools?.length) {
			body.tools = tools.map(tool => ({ type: "function", name: tool.name, description: tool.description, parameters: tool.parameters }));
			body.tool_choice = "auto";
			body.parallel_tool_calls = false;
		}
		return finish(endpoint(cfg.baseURL, "/responses"), body);
	}
	if (cfg.format === "anthropic") {
		const body = {
			model: cfg.model,
			max_tokens: maxTokens || ANTHROPIC_DEFAULT_MAX_TOKENS,
			system,
			messages: messages.map(m => ({ role: m.role, content: m.parts.map(anthropicBlock) })),
		};
		if (tools?.length) body.tools = tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters }));
		return finish(endpoint(cfg.baseURL, "/messages"), body);
	}
	if (cfg.format === "responses") {
		// store: false —— 不让服务商替你保存这次对话
		const body = { model: cfg.model, stream: false, store: false, instructions: system, input: messages.map(m => ({ role: m.role, content: m.parts.map(part => responsesPart(m.role, part)) })) };
		if (maxTokens) body.max_output_tokens = maxTokens;
		if (tools?.length) body.tools = tools.map(t => ({ type: "function", name: t.name, description: t.description, parameters: t.parameters }));
		return finish(endpoint(cfg.baseURL, "/responses"), body);
	}
	const body = {
		model: cfg.model,
		stream: false,
		messages: [{ role: "system", content: system }, ...messages.map(m => ({ role: m.role, content: openAIContent(m.parts) }))],
	};
	// 不默认限制长度：GPT-5 / o 系列等推理模型不接受 max_tokens，且会把额度花在思考上
	if (maxTokens) body[cfg.maxTokensField ?? "max_tokens"] = maxTokens;
	if (tools?.length) body.tools = tools.map(t => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
	return finish(cfg.format === "azure" ? azureEndpoint(cfg, "/chat/completions") : endpoint(cfg.baseURL, "/chat/completions"), body);
}

/**
 * 从错误响应体里挑出人能看懂的一句话。
 * @param {string} body 响应体
 * @returns {string} 错误信息（最多 200 字）
 */
export function errorMessage(body) {
	let message = body.trim();
	try {
		const json = JSON.parse(body);
		const error = json.error ?? json.message ?? json.detail ?? json;
		message = typeof error === "string" ? error : (error.message ?? JSON.stringify(error));
	} catch {
		// 不是 JSON（比如中转站返回的网页），直接用原文
	}
	return message.replace(/\s+/g, " ").slice(0, 200) || "（没有内容）";
}

/** 「内容不是 JSON」的报错；内容是空的时单独说明，多半是入口没开放这个接口，或被它前面的防护拦了 */
export function notJsonError(status, body, contentType = "") {
	if (body.trim()) return new UpstreamError(`上游返回的不是 JSON：${errorMessage(body)}`);
	return new UpstreamError(`上游返回 ${status}，但内容是空的${contentType ? `（Content-Type: ${contentType}）` : ""}。可能是这个入口没开放这个接口，或被它前面的防护拦了。`);
}

/**
 * 工具调用的参数：OpenAI 给的是 JSON 字符串，Claude 给的是对象。
 * @param {unknown} raw 原始参数
 * @returns {object} 参数对象，解析不了时为空对象
 */
function toolArguments(raw) {
	if (raw && typeof raw === "object") return raw;
	try {
		return JSON.parse(String(raw));
	} catch {
		return {};
	}
}

/**
 * 从 OpenAI Responses 的返回里取出回答和工具调用。output 是一串条目：
 * message（里面的 output_text 是回答）、function_call（工具调用）、reasoning（思考，不要）。
 * @param {{output:object[],output_text?:string}} json 解析后的响应
 * @returns {{text:string,toolCalls:{name:string,arguments:object}[]}} 回答文本与工具调用
 */
function extractResponses(json) {
	const parts = json.output
		.filter(item => item.type === "message")
		.flatMap(item => (typeof item.content === "string" ? [{ type: "output_text", text: item.content }] : Array.isArray(item.content) ? item.content : []));
	const text = parts
		.filter(part => part.type === "output_text" || part.type === "text")
		.map(part => part.text ?? "")
		.join("");
	const refusal = parts
		.filter(part => part.type === "refusal")
		.map(part => part.refusal ?? "")
		.join("");
	return {
		text: text || refusal || (typeof json.output_text === "string" ? json.output_text : ""),
		toolCalls: json.output.filter(item => item.type === "function_call").map(item => ({ name: item.name, arguments: toolArguments(item.arguments) })),
	};
}

/**
 * 从一个 JSON 对象里取出回答和工具调用（OpenAI / OpenAI Responses / Anthropic 三种格式，含流式分片）。
 * @param {object} json 解析后的响应
 * @returns {{text:string,toolCalls:{name:string,arguments:object}[]}} 回答文本与工具调用
 */
function extractReply(json) {
	if (json.type === "error" || json.error) throw new UpstreamError(`上游报错：${errorMessage(JSON.stringify(json))}`);
	// OpenAI Responses：整段返回的是 output 数组；流式分片的事件名都以 response. 开头，只有 output_text.delta 里有文字
	if (json.type === "response.output_text.delta") return { text: String(json.delta ?? ""), toolCalls: [] };
	if (json.type === "response.failed") throw new UpstreamError(`上游报错：${errorMessage(JSON.stringify(json.response?.error ?? json))}`);
	if (Array.isArray(json.output)) return extractResponses(json);
	if (typeof json.type === "string" && json.type.startsWith("response.")) return { text: "", toolCalls: [] };
	// Anthropic：content 是 block 数组；流式分片是 content_block_delta
	if (json.type === "content_block_delta") return { text: json.delta?.type === "text_delta" ? json.delta.text : "", toolCalls: [] };
	if (Array.isArray(json.content)) {
		return {
			text: json.content
				.filter(block => block.type === "text")
				.map(block => block.text)
				.join(""),
			toolCalls: json.content.filter(block => block.type === "tool_use").map(block => ({ name: block.name, arguments: toolArguments(block.input) })),
		};
	}
	// OpenAI：message.content 可能是字符串或分段数组；流式分片是 delta.content
	const choice = json.choices?.[0];
	const message = choice?.message;
	const content = message?.content ?? choice?.delta?.content ?? message?.refusal;
	return {
		text: Array.isArray(content) ? content.map(part => part.text ?? "").join("") : typeof content === "string" ? content : "",
		toolCalls: (message?.tool_calls ?? []).map(call => ({ name: call.function?.name, arguments: toolArguments(call.function?.arguments) })),
	};
}

/**
 * 解析模型返回的内容。非流式返回是 JSON；个别中转无视 stream:false 仍返回 SSE，这里一并兼容。
 * @param {number} status HTTP 状态码
 * @param {string} body 响应体文本
 * @param {string} [contentType] 响应的 Content-Type（只用在「内容是空的」的报错里）
 * @returns {{text:string,toolCalls:{name:string,arguments:object}[]}} 回答文本与工具调用
 * @throws {UpstreamError} 状态码不是 2xx、内容不是 JSON、或上游返回了错误信息时
 */
export function parseResponse(status, body, contentType) {
	if (status < 200 || status >= 300) throw new UpstreamError(`上游返回 ${status}：${errorMessage(body)}`, status);
	const reply = parseReplyBody(body, status, contentType);
	return { ...reply, text: stripThinking(reply.text) };
}

/**
 * 解析 SSE 响应（OpenAI Chat Completions、OpenAI Responses、Claude 的流式返回）。
 * Responses 的流式事件里：文字在 response.output_text.delta，工具调用在 response.output_item.done（item 是 function_call），
 * 完整的回答在 response.completed 的 response.output 里（有的服务只发这个）。同一段文字、同一个工具调用只算一次。
 * @param {string} body SSE 文本
 * @returns {{text:string,toolCalls:{name:string,arguments:object}[]}} 回答文本与工具调用
 */
function parseSseReply(body) {
	let text = "";
	let fallbackText = "";
	const toolCalls = [];
	const seenIds = new Set();
	const seenSignatures = new Set();
	const addCall = (name, args, id) => {
		if (!name) return;
		const parsed = args ?? {};
		const signature = `${name}:${JSON.stringify(parsed)}`;
		if ((id && seenIds.has(id)) || seenSignatures.has(signature)) return;
		if (id) seenIds.add(id);
		seenSignatures.add(signature);
		toolCalls.push({ name, arguments: parsed });
	};
	for (const block of body.split(/\r?\n\r?\n/)) {
		const data = block
			.split(/\r?\n/)
			.filter(line => line.startsWith("data:"))
			.map(line => line.slice(5).trimStart())
			.join("\n")
			.trim();
		if (!data || data === "[DONE]") continue;
		let json;
		try {
			json = JSON.parse(data);
		} catch {
			continue;
		}
		const type = json?.type;
		if (type === "response.output_text.delta" || type === "response.refusal.delta") {
			text += String(json.delta ?? "");
			continue;
		}
		if (type === "response.output_text.done") {
			if (!text && typeof json.text === "string") fallbackText = json.text;
			continue;
		}
		if (type === "response.output_item.done") {
			const item = json.item;
			if (item?.type === "function_call") addCall(item.name, toolArguments(item.arguments), item.call_id || item.id);
			else if (item?.type === "message" && !text) {
				const reply = extractResponses({ output: [item] });
				if (reply.text) fallbackText = reply.text;
			}
			continue;
		}
		if (type === "response.completed" || type === "response.incomplete") {
			const payload = json.response ?? {};
			if (payload.error) throw new UpstreamError(`上游报错：${errorMessage(JSON.stringify(payload.error))}`);
			if (Array.isArray(payload.output)) {
				const reply = extractResponses(payload);
				if (!text && reply.text) fallbackText = reply.text;
				for (const call of reply.toolCalls) addCall(call.name, call.arguments);
			}
			continue;
		}
		if (type === "response.failed") throw new UpstreamError(`上游报错：${errorMessage(JSON.stringify(json.response?.error ?? json))}`);
		if (type === "error" || json?.error) throw new UpstreamError(`上游报错：${errorMessage(JSON.stringify(json))}`);
		const reply = extractReply(json);
		if (reply.text) text += reply.text;
		for (const call of reply.toolCalls) addCall(call.name, call.arguments);
	}
	return { text: text || fallbackText, toolCalls };
}

/**
 * 把响应体解析成回答和工具调用（还没去掉思考过程）。
 * @param {string} body 响应体文本
 * @param {number} status HTTP 状态码
 * @param {string} [contentType] 响应的 Content-Type
 * @returns {{text:string,toolCalls:{name:string,arguments:object}[]}} 回答文本与工具调用
 */
function parseReplyBody(body, status, contentType) {
	if (/^\s*(data|event):/.test(body)) return parseSseReply(body);
	let json;
	try {
		json = JSON.parse(body);
	} catch {
		throw notJsonError(status, body, contentType);
	}
	return extractReply(json);
}

/** 回答开头一整段思考：<think>…</think>（也认 thinking、thought、reasoning），前后的空白一起去掉 */
const THINK_BLOCK = /^\s*<(think|thinking|thought|reasoning)>[\s\S]*?<\/\1>\s*/i;

/**
 * 去掉回答开头的思考过程。有的模型（或中转）把推理写在正文开头的 <think>…</think> 里，不去掉的话 Siri 会把它念出来。
 * 只认开头：正文里讲到 <think> 标签的句子不动；开头的标签没有收尾（被截断了）时也不动，免得把内容吞掉。
 * @param {string} text 模型的回答
 * @returns {string} 去掉开头思考之后的回答
 */
export function stripThinking(text) {
	let rest = text;
	while (THINK_BLOCK.test(rest)) rest = rest.replace(THINK_BLOCK, "");
	return rest;
}

/**
 * 调用模型并返回完整回答。连接被对方断开且时间够用时，会自动重发一次（见 fetchWithRetry）。
 * @param {object} cfg resolveConfig 的成功结果
 * @param {{role:string,parts:object[]}[]} messages 内部消息
 * @param {{maxTokens?:number,timeout?:number,tools?:object[],now?:Date,system?:string}} [options] 覆盖 cfg 里的 maxTokens / timeout（秒）、系统提示词（默认用 cfg.system，写作工具用自己的），可调用的工具，以及写进系统提示词的「当前时间」（默认取现在，测试时可以传入）
 * @returns {Promise<{text:string,toolCalls:{name:string,arguments:object}[]}>} 回答文本与工具调用
 * @throws {UpstreamError} 网络失败、非 2xx、上游报错时，message 是可直接给用户看的中文
 */
export async function callModel(cfg, messages, { maxTokens, timeout = cfg.timeout, tools, now = new Date(), system = cfg.system } = {}) {
	const started = Date.now();
	const budget = Number(timeout) > 0 ? Number(timeout) : 60;
	// 订阅登录：取一个能用的 access token（快过期时先刷新）
	let active = cfg;
	if (cfg.auth === "oauth") {
		try {
			const auth = await getAccessToken(cfg.oauthProvider);
			active = { ...cfg, accessToken: auth.accessToken, accountId: auth.accountId };
		} catch (error) {
			throw new UpstreamError(failureText(error));
		}
	}
	// 每次请求都在系统提示词最后附上手机上的当前时间（见 src/now.mjs）
	const prompt = `${system}\n\n${describeNow(now)}`;
	const send = async (config, seconds) => {
		const request = buildRequest(config, prompt, messages, { ...(maxTokens !== undefined && { maxTokens }), tools });
		try {
			return await fetchWithRetry({ url: request.url, method: "POST", headers: request.headers, body: request.body, timeout: seconds, ...(cfg.policy && { policy: cfg.policy }) });
		} catch (error) {
			throw new UpstreamError(`连不上模型服务：${failureText(error)}`);
		}
	};
	let response = await send(active, Math.max(1, budget - Math.floor((Date.now() - started) / 1000)));
	// 订阅登录的 access token 可能已经被服务商提前作废：刷新一次再重试
	if (response.status === 401 && cfg.auth === "oauth") {
		let auth;
		try {
			auth = await refreshOAuth(cfg.oauthProvider);
		} catch (error) {
			throw new UpstreamError(failureText(error));
		}
		active = { ...cfg, accessToken: auth.accessToken, accountId: auth.accountId };
		const left = Math.max(1, budget - Math.floor((Date.now() - started) / 1000));
		response = await send(active, left);
	}
	return parseResponse(response.status, typeof response.body === "string" ? response.body : "", headerOf(response.headers, "content-type"));
}
