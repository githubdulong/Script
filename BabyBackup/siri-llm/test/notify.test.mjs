import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { setLogLevel } from "../src/log.mjs";
import { notify } from "../src/notify.mjs";

/** 运行时把 console.log 收集起来 */
function captureLogs(action) {
	const original = console.log;
	const logs = [];
	console.log = (...args) => logs.push(args.join(" "));
	try {
		action();
	} finally {
		console.log = original;
	}
	return logs;
}

test("notify：标题、副标题、正文原样交给 $notification.post", () => {
	surge.reset();
	notify("标题", "副标题", "正文");
	assert.deepEqual(surge.notifications, [{ title: "标题", subtitle: "副标题", body: "正文", options: undefined }]);
});

test("notify：只传三个参数（老版本 Surge 只认三个）", () => {
	const original = globalThis.$notification;
	const received = [];
	globalThis.$notification = { post: (...args) => received.push(args) };
	try {
		notify("标题", "副标题", "正文");
	} finally {
		globalThis.$notification = original;
	}
	assert.deepEqual(received, [["标题", "副标题", "正文"]]);
});

test("notify：给了网址就多传一个「点击打开」的参数（Surge 手册写的 action 加 url）", () => {
	surge.reset();
	notify("标题", "副标题", "正文", "https://example.com/x");
	assert.deepEqual(surge.notifications, [{ title: "标题", subtitle: "副标题", body: "正文", options: { action: "open-url", url: "https://example.com/x" } }]);
});

test("notify：没有 $notification 时走 $notify（Quantumult X），网址参数同样带上", () => {
	const original = globalThis.$notification;
	const received = [];
	globalThis.$notification = undefined;
	globalThis.$notify = (...args) => received.push(args);
	try {
		notify("标题", "副标题", "正文", "https://example.com/x");
		notify("标题", "副标题", "正文");
	} finally {
		globalThis.$notification = original;
		delete globalThis.$notify;
	}
	assert.equal(received[0].length, 4);
	assert.equal(received[0][3].url, "https://example.com/x");
	assert.equal(received[1].length, 3, "不给网址就只传三个参数");
});

test("notify：环境里没有 $notification 时什么都不做，也不报错", () => {
	const original = globalThis.$notification;
	globalThis.$notification = undefined;
	try {
		assert.doesNotThrow(() => notify("标题", "副标题", "正文"));
	} finally {
		globalThis.$notification = original;
	}
});

test("notify：$notification.post 抛错时不往外抛，只记一条警告（不带 emoji）", () => {
	const original = globalThis.$notification;
	globalThis.$notification = {
		post() {
			throw new Error("没有通知权限");
		},
	};
	setLogLevel("WARN");
	try {
		const logs = captureLogs(() => assert.doesNotThrow(() => notify("标题", "副标题", "正文")));
		assert.ok(logs.some(line => line.includes("[WARN]")), "用 [WARN] 这样的纯文字等级");
		assert.ok(logs.join("\n").includes("通知没发出去：没有通知权限"));
	} finally {
		globalThis.$notification = original;
	}
});

test("notify：抛出的不是 Error（比如字符串）也能记下来", () => {
	const original = globalThis.$notification;
	globalThis.$notification = {
		post() {
			throw "权限被拒绝";
		},
	};
	setLogLevel("WARN");
	try {
		const logs = captureLogs(() => notify("标题", "副标题", "正文"));
		assert.ok(logs.join("\n").includes("通知没发出去：权限被拒绝"));
	} finally {
		globalThis.$notification = original;
	}
});
