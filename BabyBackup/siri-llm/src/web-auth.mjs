import { Storage } from "./deps.mjs";

/**
 * 设置面板的访问令牌。
 * 面板的地址是固定的，任何网页都可以试着往它发请求，所以修改设置、测试模型这些操作必须带上令牌。
 * 令牌只出现在跳转后的面板地址和面板页面里，别的网页拿不到。
 * 链接超过两小时没人用就失效，要重新从设置里点一次「反馈与申诉」。
 */
const KEY = "SiriLLMPanelToken";
/** 令牌多久没用就失效（毫秒） */
export const TOKEN_TTL = 2 * 60 * 60 * 1000;

/**
 * 生成随机令牌（十六进制）。优先用系统的安全随机数；环境里没有时退回 Math.random。
 * @param {number} [bytes] 随机字节数，默认 16（令牌长 32 个字符）
 * @param {{getRandomValues?:(array:Uint8Array)=>unknown}|undefined} [source] 随机数来源，测试时可以传入替身
 * @returns {string} 令牌
 */
export function randomToken(bytes = 16, source = globalThis.crypto) {
	const data = new Uint8Array(bytes);
	if (typeof source?.getRandomValues === "function") source.getRandomValues(data);
	else for (let i = 0; i < bytes; i++) data[i] = Math.floor(Math.random() * 256);
	return Array.from(data, byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * 两段文字是否相同。逐字比较、不会因为前面不同就提前结束，避免靠响应时间猜令牌。
 * @param {string} a 文字
 * @param {string} b 文字
 * @returns {boolean} 相同返回 true
 */
function sameText(a, b) {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

/**
 * 保存着的令牌是否还有效。
 * @param {unknown} saved 存储里读到的内容
 * @param {number} now 当前时间（毫秒时间戳）
 * @returns {boolean} 有效返回 true
 */
const isLive = (saved, now) => Boolean(saved && typeof saved === "object" && typeof saved.token === "string" && saved.token && typeof saved.t === "number" && now - saved.t >= 0 && now - saved.t < TOKEN_TTL);

/**
 * 取得面板令牌：现有的还有效就沿用（反复点「反馈与申诉」不会让之前的链接作废），否则新生成一个。
 * @param {number} [now] 当前时间（毫秒时间戳），测试时可以传入
 * @returns {string} 令牌
 */
export function issueToken(now = Date.now()) {
	const saved = Storage.getItem(KEY, null);
	if (isLive(saved, now)) {
		Storage.setItem(KEY, { token: saved.token, t: now });
		return saved.token;
	}
	const token = randomToken();
	Storage.setItem(KEY, { token, t: now });
	return token;
}

/**
 * 检查请求带来的令牌。通过时顺延有效期。
 * @param {unknown} candidate 请求带来的令牌
 * @param {number} [now] 当前时间（毫秒时间戳），测试时可以传入
 * @returns {boolean} 令牌正确且没过期返回 true
 */
export function checkToken(candidate, now = Date.now()) {
	const saved = Storage.getItem(KEY, null);
	if (typeof candidate !== "string" || !isLive(saved, now) || !sameText(candidate, saved.token)) return false;
	Storage.setItem(KEY, { token: saved.token, t: now });
	return true;
}
