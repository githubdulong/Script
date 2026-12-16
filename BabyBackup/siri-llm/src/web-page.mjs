import { APP } from "./platform.mjs";
import { client } from "./web-client.mjs";
import { glass } from "./web-glass.mjs";
import { FAVICON_DARK, FAVICON_LIGHT } from "./web-icon.mjs";
import { STYLE } from "./web-style.mjs";

const TITLE = "Siri 大模型";

/**
 * 把文字放进网页前先转义，免得里面的 < > & " ' 被当成网页代码。
 * @param {unknown} text 文字
 * @returns {string} 转义后的文字
 */
const escapeHtml = text => String(text).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

/**
 * 页面的响应头。
 * 内容安全策略（CSP）只放行带本次随机数的脚本和样式，页面里不能被塞进别的代码；
 * 图片只允许 data: 地址（内嵌浅/深双模式品牌图标，和面板里测试画图的预览）；带脚本的页面只允许连自己（面板接口），别的一律禁止。
 * 不让别的网页嵌套它，不发送来源（令牌在地址里，不能泄漏出去），不缓存。
 * @param {string} nonce 本次响应的随机数
 * @param {{script?:boolean}} [options] script 为 true 时放行带随机数的脚本
 * @returns {Record<string, string>} 响应头
 */
export function pageHeaders(nonce, { script = false } = {}) {
	const extra = script ? `script-src 'nonce-${nonce}'; connect-src 'self'; ` : "";
	return {
		"Content-Type": "text/html; charset=utf-8",
		"Cache-Control": "no-store",
		"Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; img-src data:; ${extra}base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
		"X-Frame-Options": "DENY",
		"X-Content-Type-Options": "nosniff",
		"Referrer-Policy": "no-referrer",
	};
}

/**
 * 页面外壳：头部、样式、正文。
 * @param {{nonce:string,body:string,script?:string}} parts nonce 是本次响应的随机数；body 是正文；script 是页面脚本
 * @returns {string} 完整网页
 */
const shell = ({ nonce, body, script = "" }) => `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#eef2f6">
<meta name="theme-color" content="#eef2f6" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0f131a" media="(prefers-color-scheme: dark)">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="${TITLE}">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="format-detection" content="telephone=no">
<meta name="referrer" content="no-referrer">
<link rel="icon" type="image/png" media="(prefers-color-scheme: light)" href="${FAVICON_LIGHT}">
<link rel="icon" type="image/png" media="(prefers-color-scheme: dark)" href="${FAVICON_DARK}">
<link rel="apple-touch-icon" href="${FAVICON_LIGHT}">
<title>${TITLE}</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
${body}
${script}
</body>
</html>
`;

/** 应用标志（跟随系统深浅色切换浅色 / 深色手绘图标），用来给简单页面做个标志 */
const LOGO = `<picture class="logo"><source media="(prefers-color-scheme: dark)" srcset="${FAVICON_DARK}"><img src="${FAVICON_LIGHT}" alt=""></picture>`;

/** 一个只有标志、大标题和一段话的简单页面 */
const simplePage = ({ nonce, heading, lines }) =>
	shell({
		nonce,
		body: `<main class="notice">
${LOGO}
<h1>${escapeHtml(heading)}</h1>
<p>${escapeHtml(lines.join("\n"))}</p>
</main>`,
	});

/**
 * 设置面板本体。页面里只有一个空的容器和一段脚本，界面由脚本生成（见 web-client.mjs）。
 * @param {{token:string,nonce:string}} options token 是访问令牌（只能是十六进制，页面脚本用它调用接口）；nonce 是本次响应的随机数；页面还会拿到运行在哪个代理工具里
 * @returns {string} 网页
 */
export function renderPanelPage({ token, nonce }) {
	if (!/^[0-9a-f]+$/.test(token)) throw new Error("令牌格式不对");
	return shell({
		nonce,
		body: '<div id="app"></div>\n<div id="layer"></div>',
		script: `<script nonce="${nonce}">(${glass.toString()})();</script>\n<script nonce="${nonce}">(${client.toString()})(${JSON.stringify({ token, app: APP })});</script>`,
	});
}

/**
 * 链接过期、打不开之类的提示页。
 * @param {{heading:string,lines:string[],nonce:string}} options heading 是大标题；lines 是正文，每项一行
 * @returns {string} 网页
 */
export const renderNoticePage = ({ heading, lines, nonce }) => simplePage({ nonce, heading, lines });
