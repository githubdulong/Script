import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import "./surge-global.mjs";
import { ACTION_NAMES } from "../src/web-api.mjs";
import { client } from "../src/web-client.mjs";
import { glass } from "../src/web-glass.mjs";
import { pageHeaders, renderNoticePage, renderPanelPage } from "../src/web-page.mjs";
import { STYLE } from "../src/web-style.mjs";

const NONCE = "0123456789abcdef0123456789abcdef";
const TOKEN = "a1b2c3d4e5f60718293a4b5c6d7e8f90";

test("pageHeaders：只放行带本次随机数的样式（和脚本），不允许 unsafe-inline；不让别人嵌套、不发来源、不缓存", () => {
	const plain = pageHeaders(NONCE);
	assert.equal(plain["Content-Type"], "text/html; charset=utf-8");
	assert.equal(plain["Cache-Control"], "no-store");
	assert.equal(plain["X-Frame-Options"], "DENY");
	assert.equal(plain["X-Content-Type-Options"], "nosniff");
	assert.equal(plain["Referrer-Policy"], "no-referrer");
	const csp = plain["Content-Security-Policy"];
	assert.ok(csp.startsWith("default-src 'none'"));
	assert.ok(csp.includes(`style-src 'nonce-${NONCE}'`));
	assert.ok(csp.includes("frame-ancestors 'none'") && csp.includes("base-uri 'none'") && csp.includes("form-action 'none'"));
	assert.ok(!csp.includes("unsafe-inline") && !csp.includes("unsafe-eval"));
	assert.ok(!csp.includes("script-src") && !csp.includes("connect-src"), "没有脚本的页面什么脚本和联网都不放行");
	assert.ok(csp.includes("img-src data:"), "页面的空图标是 data 地址，要放行，不然控制台会报错");

	const withScript = pageHeaders(NONCE, { script: true })["Content-Security-Policy"];
	assert.ok(withScript.includes(`script-src 'nonce-${NONCE}'`));
	assert.ok(withScript.includes("connect-src 'self'"), "只允许连自己（面板接口）");
	assert.ok(withScript.includes("img-src data:"), "测试画图的预览要用 data 地址的图片");
	assert.ok(!withScript.includes("unsafe-inline") && !withScript.includes("unsafe-eval") && !withScript.includes("*"));
});

test("renderPanelPage：一个空的容器 + 一段脚本；脚本就是网页端程序本身，拿到的只有令牌", () => {
	const html = renderPanelPage({ token: TOKEN, nonce: NONCE });
	assert.ok(html.startsWith("<!doctype html>"));
	assert.ok(html.includes('<html lang="zh-CN">'));
	assert.ok(html.includes("<title>Siri 大模型</title>"));
	assert.ok(html.includes('<div id="app"></div>') && html.includes('<div id="layer"></div>'));
	assert.ok(html.includes('content="width=device-width,initial-scale=1,viewport-fit=cover"'), "适配刘海和底部横条");
	assert.ok(html.includes('<meta name="color-scheme" content="light dark">'));
	assert.ok(html.includes('<link rel="icon" type="image/png" media="(prefers-color-scheme: light)" href="data:image/png;base64,') && html.includes('<link rel="icon" type="image/png" media="(prefers-color-scheme: dark)" href="data:image/png;base64,') && html.includes('<link rel="apple-touch-icon" href="data:image/png;base64,'), "浅深双模式网页图标与主屏图标");
	for (const meta of ['<meta name="apple-mobile-web-app-capable" content="yes">', '<meta name="mobile-web-app-capable" content="yes">', '<meta name="apple-mobile-web-app-title" content="Siri 大模型">', '<meta name="apple-mobile-web-app-status-bar-style" content="default">', '<meta name="format-detection" content="telephone=no">', '<meta name="theme-color" content="#eef2f6">', '<meta name="theme-color" content="#eef2f6" media="(prefers-color-scheme: light)">', '<meta name="theme-color" content="#0f131a" media="(prefers-color-scheme: dark)">']) {
		assert.ok(html.includes(meta), `像应用一样的网页：缺少 ${meta}`);
	}
	assert.equal(html.split("<script").length - 1, 2, "两段脚本：玻璃折射、网页端程序");
	assert.equal(html.split("<style").length - 1, 1);
	assert.ok(html.includes(`<style nonce="${NONCE}">`));

	const scripts = [...html.matchAll(/<script nonce="([0-9a-f]+)">([\s\S]*?)<\/script>/g)];
	assert.equal(scripts.length, 2);
	for (const script of scripts) {
		assert.equal(script[1], NONCE);
		new vm.Script(script[2]);
	}
	assert.equal(scripts[0][2], `(${glass.toString()})();`, "第一段：玻璃折射，不带任何参数");
	assert.equal(scripts[1][2], `(${client.toString()})(${JSON.stringify({ token: TOKEN, app: "Surge" })});`, "第二段：网页端程序，拿到的只有令牌和代理工具的名字");
	assert.ok(!scripts[0][2].replace(glass.toString(), "").includes(NONCE) && !scripts[1][2].replace(client.toString(), "").includes(NONCE), "随机数只在标签属性里");
	assert.ok(html.indexOf(scripts[0][2]) < html.indexOf(scripts[1][2]), "玻璃折射先运行，网页端程序画出卡片时它已经在监听了");
});

test("renderPanelPage：令牌只能是十六进制，别的一律拒绝（不会把任何东西带进页面脚本里）", () => {
	for (const bad of ["", "XYZ", "abc def", '";alert(1);"', "abc</script>", "ABC", "a-b", "abc\n"]) {
		assert.throws(() => renderPanelPage({ token: bad, nonce: NONCE }), /令牌格式不对/, JSON.stringify(bad));
	}
});

test("renderNoticePage：有标志和大标题；标题和正文里的网页代码会被转义；多行正文用换行连接；没有脚本", () => {
	const html = renderNoticePage({ heading: "<b>标题</b>", lines: ["<img src=x onerror=alert(1)>", "第二行 & 第三行"], nonce: NONCE });
	assert.ok(!html.includes("<img src=x") && !html.includes("<b>"));
	assert.ok(html.includes("<h1>&lt;b&gt;标题&lt;/b&gt;</h1>"));
	assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;\n第二行 &amp; 第三行"));
	assert.ok(!html.includes("<script"));
	assert.ok(html.includes('<main class="notice">') && html.includes('<picture class="logo"><source media="(prefers-color-scheme: dark)"'), "有深浅自适应标志");
});

test("样式：不引用任何外部资源，支持深色模式和刘海屏的安全区域", () => {
	assert.ok(!/url\(|@import|https?:|\/\/[a-z]/i.test(STYLE), "样式里不能有外部地址（页面的内容安全策略也不会放行）");
	assert.ok(STYLE.includes("prefers-color-scheme:dark"));
	assert.ok(STYLE.includes("env(safe-area-inset-bottom)") && STYLE.includes("env(safe-area-inset-top)"));
	assert.ok(STYLE.includes("-apple-system"), "用系统字体");
	assert.ok(STYLE.includes("@media (min-width:900px)"), "宽屏换成侧栏");
	// 手机上输入框的字号不能小于 16px，否则 iOS 一点输入框就会放大页面；只有电脑（鼠标）才缩小
	const rule = start => STYLE.slice(STYLE.indexOf(start), STYLE.indexOf("}", STYLE.indexOf(start)));
	for (const start of [".row input[type=text],.search{", "\ntextarea{", ".row.chevron select{"]) assert.match(rule(start), /font-size:16px/, start);
	assert.ok(STYLE.indexOf("@media (hover:hover) and (pointer:fine){\ninput,textarea") > 0, "只有电脑才把输入框字号缩小");
	assert.ok(!STYLE.includes("</style"), "样式里不能提前结束 style 标签");
});

const source = client.toString();

test("网页端程序：不使用任何会把文字当成网页代码或可以执行代码的接口", () => {
	for (const bad of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function", "javascript:", "srcdoc", "importScripts", "localStorage", "sessionStorage", "document.cookie", "window.open", "XMLHttpRequest"]) {
		assert.ok(!source.includes(bad), `网页端程序里不应该出现 ${bad}`);
	}
	assert.ok(!/setAttribute\(\s*["']on/i.test(source), "不用 setAttribute 设置内联事件");
	assert.ok(!/<\/script|<!--/i.test(source), "放进页面的 <script> 里，不能出现会提前结束它的写法");
	assert.ok(source.includes("replaceChildren") && source.includes("append("), "界面用文本节点生成");
});

test("网页端程序：调用的接口都存在，而且后端的每个接口它都用到了；请求头里的令牌名和路由一致；请求不带 cookie", () => {
	const used = [...source.matchAll(/api\("([a-z-]+)"/g)].map(match => match[1]);
	assert.ok(used.length > 8);
	for (const name of used) assert.ok(ACTION_NAMES.includes(name), `网页端调用了不存在的接口：${name}`);
	for (const name of ACTION_NAMES) assert.ok(used.includes(name), `后端的接口没人用：${name}`);
	assert.ok(source.includes('"X-Siri-Token"'));
	assert.ok(source.includes('credentials: "omit"'));
	assert.ok(source.includes('cache: "no-store"'));
});

test("网页端程序：自给自足、体积合理、没有 emoji", () => {
	assert.ok(source.startsWith("function client(boot)"));
	assert.ok(source.length < 60_000, `太大了：${source.length}`);
	assert.ok(!new RegExp(`\\p{Extended_Pictographic}|${String.fromCharCode(0xfe0f)}`, "u").test(source));
	// 在一个什么都没有的环境里运行：只要引用了模块里的变量，就会在这里报 ReferenceError
	const sandbox = { document: { getElementById: () => ({ append() {}, replaceChildren() {} }), createElement: () => ({ append() {}, addEventListener() {}, classList: { toggle() {} }, setAttribute() {} }), createElementNS: () => ({ append() {}, setAttribute() {} }) }, fetch: () => new Promise(() => {}), setTimeout, clearTimeout };
	assert.doesNotThrow(() => vm.runInNewContext(`(${source})({ token: "abc" })`, sandbox));
});
