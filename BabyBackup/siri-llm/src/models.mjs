import { fetch } from "./deps.mjs";
import { headerOf } from "./headers.mjs";
import { UpstreamError, apiRoot, errorMessage, failureText, notJsonError, requestHeaders } from "./llm.mjs";

/** 最多返回多少个模型名（个别中转会列出上千个） */
const MAX_MODELS = 500;

/** 不是用来对话的模型：嵌入、重排、语音、审核、画图 / 视频生成。选对话模型时默认藏起来 */
const NOT_CHAT = /embed|rerank|tts|transcribe|whisper|moderation|dall-e|gpt-image|imagen|nano-banana|gemini-[a-z0-9.-]*-image|stable-diffusion|sdxl|flux|seedream|seedance|kling|cogview|recraft|grok-imagine/i;

/**
 * 这个模型名看起来是不是用来对话的（按名字判断，只用来整理列表，不影响能不能填）。
 * @param {string} id 模型名
 * @returns {boolean} 不像嵌入、语音、画图这类模型就返回 true
 */
export const isChatModel = id => !NOT_CHAT.test(id);

/**
 * 构造「列出模型」的请求：OpenAI 兼容（含 Responses）的是 GET {前缀}/models，Claude 是 GET {前缀}/models?limit=1000。
 * 自定义服务商里设的 User-Agent 和额外请求头也会带上（有的中转没有它们连模型列表都不给看）。
 * @param {{format:string,provider:string,baseURL:string,key:string,userAgent?:string,headers?:object}} source 对话配置（resolveConfig 的成功结果），或画图的配置加上 format: "openai"
 * @returns {{url:string,headers:Record<string,string>}} 请求
 */
export function buildModelsRequest(source) {
	const root = apiRoot(source.baseURL);
	return {
		url: source.format === "anthropic" ? `${root}/models?limit=1000` : `${root}/models`,
		headers: requestHeaders(source),
	};
}

/**
 * 从「列出模型」的返回里取出模型名：去重、按字母排序。
 * 兼容 { data: [{ id }] }（OpenAI、Claude）、{ models: [...] }、直接是数组，以及 Gemini 带的 models/ 前缀。
 * @param {number} status HTTP 状态码
 * @param {string} body 响应体文本
 * @param {string} [contentType] 响应的 Content-Type（只用在「内容是空的」的报错里）
 * @returns {string[]} 模型名
 * @throws {UpstreamError} 状态码不是 2xx、内容不是 JSON、或上游返回了错误信息时
 */
export function parseModels(status, body, contentType) {
	if (status < 200 || status >= 300) throw new UpstreamError(`上游返回 ${status}：${errorMessage(body)}`, status);
	let json;
	try {
		json = JSON.parse(body);
	} catch {
		throw notJsonError(status, body, contentType);
	}
	if (json?.error) throw new UpstreamError(`上游报错：${errorMessage(JSON.stringify(json))}`);
	const list = Array.isArray(json) ? json : (json?.data ?? json?.models);
	const ids = (Array.isArray(list) ? list : [])
		.map(item => (typeof item === "string" ? item : (item?.id ?? item?.name)))
		.filter(id => typeof id === "string" && id !== "")
		.map(id => id.replace(/^models\//, ""));
	return [...new Set(ids)].sort().slice(0, MAX_MODELS);
}

/**
 * 向服务商要一份可用的模型列表。
 * @param {{format:string,provider:string,baseURL:string,key:string,policy?:string}} source 对话配置，或画图的配置加上 format: "openai" 和 policy
 * @param {{timeout?:number}} [options] 超时（秒）
 * @returns {Promise<string[]>} 模型名
 * @throws {UpstreamError} 网络失败、非 2xx、返回里没有模型信息时，message 是可直接给用户看的中文
 */
export async function listModels(source, { timeout = 15 } = {}) {
	if (source.auth === "oauth") throw new UpstreamError("订阅登录不支持列出模型，请直接填写模型名。");
	if (source.format === "azure") throw new UpstreamError("Azure OpenAI 没法列出部署，请直接填部署名称。");
	const { url, headers } = buildModelsRequest(source);
	let response;
	try {
		response = await fetch({ url, method: "GET", headers, timeout, ...(source.policy && { policy: source.policy }) });
	} catch (error) {
		throw new UpstreamError(`连不上模型服务：${failureText(error)}`);
	}
	return parseModels(response.status, typeof response.body === "string" ? response.body : "", headerOf(response.headers, "content-type"));
}
