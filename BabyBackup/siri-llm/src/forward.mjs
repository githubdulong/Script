import { fetch } from "./deps.mjs";

/** 转发时不带的请求头：由 fetch 自己算（地址、长度、连接），或会让对方压缩 */
const SKIP_REQUEST = /^(?::.*|host|content-length|connection|keep-alive|proxy-connection|accept-encoding)$/i;
/** 转发回来的响应不带的头：内容已经解开，长度和编码对不上了 */
const SKIP_RESPONSE = /^(?:content-length|content-encoding|transfer-encoding|connection|keep-alive)$/i;
/** 等原服务器最多多少秒 */
const TIMEOUT = 60;

const pick = (headers, skip) => Object.fromEntries(Object.entries(headers ?? {}).filter(([name]) => !skip.test(name)));

/** Quantumult X 的 echo 脚本只能返回响应、不能说「放行」：要放行时自己把原请求发出去，响应原样交回去 */
export async function forward() {
	const { url, method = "GET", headers, body } = globalThis.$request ?? {};
	try {
		const response = await fetch({ url, method, headers: pick(headers, SKIP_REQUEST), ...(body && { body }), timeout: TIMEOUT });
		return { status: response.status, headers: pick(response.headers, SKIP_RESPONSE), body: response.body ?? "" };
	} catch {
		return { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8" }, body: "Bad Gateway" };
	}
}
