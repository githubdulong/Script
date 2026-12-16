import { ENTRY_PATH, OAUTH_HOST, PANEL_PATH } from "./constants.mjs";
import { complete, log, setLogLevel } from "./log.mjs";
import { headerOf } from "./headers.mjs";
import { announceMove } from "./notice.mjs";
import { loadArgs } from "./settings.mjs";
import { ApiError, handleApi } from "./web-api.mjs";
import { checkToken, issueToken, randomToken } from "./web-auth.mjs";
import { pageHeaders, renderNoticePage, renderPanelPage } from "./web-page.mjs";

/** 面板页面调用接口时，在这个请求头里带访问令牌（自定义请求头会让别的网页无法跨站发请求） */
const TOKEN_HEADER = "x-siri-token";
const EXPIRED = ["回到 iOS 设置，点千问的「反馈与申诉」。", "会重新打开设置面板。"];

const reasonOf = error => error?.message ?? String(error);

/**
 * 看请求落在哪个地址上。
 * @param {string} url 请求地址
 * @returns {{kind:"entry"|"page"|"api"|"missing",token?:string,action?:string}} entry 是「反馈与申诉」页面；page 是面板页面（token 是地址里带的令牌）；api 是面板接口（action 是操作名）
 */
export function route(url) {
	const match = /^https:\/\/[^/?#]+(\/[^?#]*)(?:\?([^#]*))?/.exec(url);
	if (!match) return { kind: "missing" };
	const [, path, query = ""] = match;
	if (path === ENTRY_PATH) return { kind: "entry" };
	if (path === PANEL_PATH) return { kind: "page", token: /(?:^|&)t=([0-9a-f]+)(?:&|$)/.exec(query)?.[1] ?? "" };
	if (path.startsWith(`${PANEL_PATH}api/`)) return { kind: "api", action: path.slice(PANEL_PATH.length + 4) };
	return { kind: "missing" };
}

const respond = (status, headers, body) => ({ response: { status, headers, body } });
const html = (status, nonce, body, script = false) => respond(status, pageHeaders(nonce, { script }), body);
const json = (status, data) => respond(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }, JSON.stringify(data));
/** 每个页面响应用一个新的随机数（内容安全策略要用） */
const newNonce = () => randomToken(16);

// 在 iOS 设置里点「反馈与申诉」：直接跳到带令牌的面板地址（不缓存，旧令牌不会被浏览器记住）
function entry() {
	const url = `https://${OAUTH_HOST}${PANEL_PATH}?t=${issueToken()}`;
	log.info("已跳转到设置面板");
	return respond(302, { Location: url, "Cache-Control": "no-store" }, "");
}

/**
 * 打开面板页面。令牌不对或过期时给提示页。
 * @param {string} token 地址里带的令牌
 * @returns {object} 交给 `$done` 的内容
 */
function panel(token) {
	const nonce = newNonce();
	if (!checkToken(token)) {
		log.warn("面板链接已过期或令牌不对");
		return html(403, nonce, renderNoticePage({ heading: "链接已过期", lines: EXPIRED, nonce }));
	}
	return html(200, nonce, renderPanelPage({ token, nonce }), true);
}

/**
 * 处理面板接口请求：必须是同站的 POST，并带着正确的令牌。
 * @param {{method?:string,headers?:Record<string,string>,body?:string}} request 请求
 * @param {string} action 操作名
 * @returns {Promise<object>} 交给 `$done` 的内容
 */
async function api(request, action) {
	if (request.method !== "POST") return json(405, { ok: false, error: "只支持 POST。" });
	// 浏览器会标明请求从哪里发起；不是面板自己发的（比如别的网页），一律拒绝
	const site = headerOf(request.headers, "sec-fetch-site");
	if (site && site !== "same-origin") return json(403, { ok: false, error: "不允许从别的网页调用。" });
	if (!checkToken(headerOf(request.headers, TOKEN_HEADER))) return json(401, { ok: false, error: "链接已过期，请回到设置里重新打开。" });
	try {
		return json(200, await handleApi(action, request.body));
	} catch (error) {
		if (error instanceof ApiError) return json(error.status, { ok: false, error: error.message });
		throw error;
	}
}

/**
 * http-request 脚本入口：负责两个地址 ——
 * 「反馈与申诉」页面（跳到设置面板）和设置面板（页面 + 接口）。这些地址都不会真的访问千问。
 * @returns {Promise<void>} `$done` 被调用后结束
 */
export async function run() {
	let target = { kind: "missing" };
	try {
		setLogLevel(loadArgs().LogLevel);
		announceMove();
		const request = globalThis.$request ?? {};
		target = route(request.url ?? "");
		log.debug(`设置面板请求：${request.method} ${target.kind}`);
		if (target.kind === "entry") return complete(entry());
		if (target.kind === "page") return complete(panel(target.token));
		if (target.kind === "api") return complete(await api(request, target.action));
		complete(respond(404, { "Content-Type": "text/plain; charset=utf-8" }, "Not Found"));
	} catch (error) {
		log.error(reasonOf(error));
		const message = `面板出错了：${reasonOf(error)}`;
		const nonce = newNonce();
		complete(target.kind === "api" ? json(500, { ok: false, error: message }) : html(500, nonce, renderNoticePage({ heading: "出错了", lines: [message], nonce })));
	}
}
