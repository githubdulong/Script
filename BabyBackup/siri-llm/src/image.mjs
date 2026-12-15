import { secondsLeft } from "./budget.mjs";
import { base64ToBytes, bytesToBase64, describeImage, randomHex } from "./bytes.mjs";
import { IMAGE_HOST, IMAGE_PATH, USER_AGENT } from "./constants.mjs";
import { headerOf } from "./headers.mjs";
import { UpstreamError, endpoint, errorMessage, failureText, fetchWithRetry, mergeHeaders, notJsonError } from "./llm.mjs";
import { CHUNK_CHARS, MAX_CHUNKS, saveImage } from "./state.mjs";
import { GEMINI_ROOT, isGeminiURL } from "./urls.mjs";

/** 图片原文件的大小上限：最多 MAX_CHUNKS 块，每块 CHUNK_CHARS 个 base64 字符（3 字节变 4 个字符） */
export const MAX_IMAGE_BYTES = (MAX_CHUNKS * CHUNK_CHARS * 3) / 4;

/** 字节数 → 一位小数的 MB（向上取，免得「9.0 MB 超过了 9.0 MB」） */
const megabytes = size => (Math.ceil(size / 1e5) / 10).toFixed(1);

/** 让对话模型决定「要不要画图、画什么」的工具。模型调用它，脚本再去请求画图接口 */
export const IMAGE_TOOL = {
	name: "generate_image",
	description: "根据用户的要求画一张图片。只在用户明确要求画图、生成图片、换一张图（包括换头像、壁纸）时调用。",
	parameters: {
		type: "object",
		properties: {
			prompt: { type: "string", description: "给绘图模型的详细描述，用英文写：主体、风格、构图、光线、色调。" },
			caption: { type: "string", description: "用用户的语言写一两句话，向用户说明画了什么。" },
		},
		required: ["prompt", "caption"],
	},
};

/**
 * 构造画图请求。地址是 Google 的，走 Gemini 原生的 :generateContent
 * （Nano Banana 只有这一条路；Google 的 OpenAI 兼容层会把 /images/generations 转成已经下线的 Imagen :predict，直接 404）；
 * 其余都是 OpenAI 风格的 /images/generations。
 * @param {{baseURL:string,key:string,model:string,extra:object,userAgent?:string,headers?:object}} image resolveConfig 里的 image 配置（自定义服务商的 User-Agent 和额外请求头也会带上）
 * @param {string} prompt 画图用的描述
 * @returns {{url:string,headers:Record<string,string>,body:string}} 请求
 */
export function buildImageRequest(image, prompt) {
	const headers = { "Content-Type": "application/json", Accept: "application/json", "User-Agent": image.userAgent || USER_AGENT };
	if (isGeminiURL(image.baseURL)) {
		return {
			url: `${GEMINI_ROOT}/models/${encodeURIComponent(image.model.replace(/^models\//, ""))}:generateContent`,
			headers: mergeHeaders({ ...headers, ...(image.key && { "x-goog-api-key": image.key }) }, image.headers),
			body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["IMAGE"] } }),
		};
	}
	return {
		url: endpoint(image.baseURL, "/images/generations"),
		headers: mergeHeaders({ ...headers, ...(image.key && { Authorization: `Bearer ${image.key}` }) }, image.headers),
		body: JSON.stringify({ model: image.model, prompt, ...image.extra }),
	};
}

/**
 * 读 Gemini 原生接口的返回：取第一张图（跳过 thought 草图）；没有图时，把拦截原因、结束原因、模型回的文字说清楚。
 * @param {object} json 响应体
 * @returns {{b64:string}} 图片的 base64 内容
 * @throws {UpstreamError} 返回里没有图片时
 */
function geminiImage(json) {
	const candidate = json.candidates?.[0];
	const parts = candidate?.content?.parts ?? [];
	for (const part of parts) {
		const blob = part.inlineData ?? part.inline_data;
		if (!part.thought && blob?.data) return { b64: blob.data };
	}
	const blocked = json.promptFeedback?.blockReason;
	if (blocked) throw new UpstreamError(`上游拦截了这个描述（${blocked}），换个说法再试。`);
	const said = parts
		.filter(part => !part.thought && typeof part.text === "string")
		.map(part => part.text)
		.join(" ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 120);
	const reason = candidate?.finishReason;
	if (reason && reason !== "STOP") throw new UpstreamError(`上游没有出图（${reason}）${said ? `：${said}` : "。"}`);
	throw new UpstreamError(said ? `上游只回了文字，没有出图：${said}` : "上游没有返回图片。");
}

/**
 * 解析画图接口的返回：可能是 base64（gpt-image、Gemini），也可能是图片网址（Grok、部分中转）。
 * @param {number} status HTTP 状态码
 * @param {string} body 响应体文本
 * @param {string} [contentType] 响应的 Content-Type（只用在「内容是空的」的报错里）
 * @returns {{b64?:string,url?:string}} 图片的 base64 内容或网址
 * @throws {UpstreamError} 状态码不是 2xx、返回里没有图片时
 */
export function parseImageResponse(status, body, contentType) {
	if (status < 200 || status >= 300) throw new UpstreamError(`上游返回 ${status}：${errorMessage(body)}`, status);
	let json;
	try {
		json = JSON.parse(body);
	} catch {
		throw notJsonError(status, body, contentType);
	}
	if (json.error) throw new UpstreamError(`上游报错：${errorMessage(JSON.stringify(json))}`);
	if (Array.isArray(json.candidates) || json.promptFeedback) return geminiImage(json);
	// OpenAI 风格是 data[]；硅基流动等是 images[]
	const item = json.data?.[0] ?? json.images?.[0];
	if (item?.b64_json || item?.b64) return { b64: item.b64_json ?? item.b64 };
	if (typeof item?.url === "string") return { url: item.url };
	throw new UpstreamError("上游没有返回图片。");
}

/**
 * 下载一张图片。
 * @param {string} url 图片网址
 * @param {{timeout:number,policy?:string}} options 超时（秒）和请求用的策略
 * @returns {Promise<Uint8Array>} 图片字节
 * @throws {UpstreamError} 下载失败时
 */
async function downloadImage(url, { timeout, policy }) {
	let response;
	try {
		response = await fetchWithRetry({ url, method: "GET", headers: { Accept: "image/*", "User-Agent": USER_AGENT }, timeout, "binary-mode": true, ...(policy && { policy }) });
	} catch (error) {
		throw new UpstreamError(`下载图片失败：${failureText(error)}`);
	}
	if (response.status < 200 || response.status >= 300) throw new UpstreamError(`下载图片失败：HTTP ${response.status}`, response.status);
	const data = response.bodyBytes ?? response.body;
	if (!ArrayBuffer.isView(data)) throw new UpstreamError("下载图片失败：拿到的不是图片数据。");
	return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/**
 * 调用画图接口，拿到图片字节。
 * @param {object} image resolveConfig 里的 image 配置（ok 为 true 的那种）
 * @param {string} prompt 画图用的描述
 * @param {{timeout:number,policy?:string}} options 生成加下载一共能用多少秒，和请求用的策略
 * @returns {Promise<Uint8Array>} 图片字节
 * @throws {UpstreamError} 请求失败、返回里没有图片时
 */
export async function generateImage(image, prompt, { timeout, policy }) {
	const started = Date.now();
	const request = buildImageRequest(image, prompt);
	let response;
	try {
		response = await fetchWithRetry({ ...request, method: "POST", timeout, ...(policy && { policy }) });
	} catch (error) {
		throw new UpstreamError(`连不上画图服务：${failureText(error)}`);
	}
	const result = parseImageResponse(response.status, typeof response.body === "string" ? response.body : "", headerOf(response.headers, "content-type"));
	// 下载只能用生成剩下的时间，两段加起来不能超过总时限
	const left = Math.max(1, secondsLeft(started, timeout));
	const bytes = result.b64 ? base64ToBytes(result.b64) : await downloadImage(result.url, { timeout: left, policy });
	if (bytes.length === 0) throw new UpstreamError("上游返回的图片是空的。");
	return bytes;
}

/**
 * 检查图片能不能真正用上：大小要放得进 Surge 的本地存储，格式要是 Siri 认的三种。
 * @param {Uint8Array} bytes 图片字节
 * @returns {{mime:string,ext:string,width:number,height:number,known:boolean}} 图片格式和尺寸
 * @throws {UpstreamError} 图片太大或格式不支持时
 */
export function inspectImage(bytes) {
	if (bytes.length > MAX_IMAGE_BYTES) throw new UpstreamError(`图片太大（${megabytes(bytes.length)} MB），超过了本地能存的 ${megabytes(MAX_IMAGE_BYTES)} MB。请换更小的尺寸，或让绘图服务返回 JPEG。`);
	const info = describeImage(bytes);
	if (!info.known) throw new UpstreamError("上游返回的图片格式不支持（只支持 PNG、JPEG、WebP）。");
	return info;
}

/**
 * 把图片存进 Surge 本地存储，并给出让 Siri 来取的地址。
 * 这个地址在千问图片所在的主机名下，会被模块里的图片脚本拦下并直接返回存好的图片，不会真的访问外网。
 * @param {Uint8Array} bytes 图片字节
 * @returns {{url:string,width:number,height:number}} 本地图片地址和图片尺寸
 * @throws {UpstreamError} 图片太大或格式不支持时
 */
export function publishImage(bytes) {
	const info = inspectImage(bytes);
	const id = randomHex(32);
	saveImage({ id, mime: info.mime, b64: bytesToBase64(bytes) });
	return { url: `https://${IMAGE_HOST}${IMAGE_PATH}${id}.${info.ext}`, width: info.width, height: info.height };
}
