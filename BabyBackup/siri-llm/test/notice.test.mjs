import assert from "node:assert/strict";
import { basename } from "node:path";
import { test } from "node:test";
import vm from "node:vm";
import { build } from "esbuild";
import { bundleOptions } from "../bundle-options.mjs";
import { ENTRY_PATH, OAUTH_HOST, SIRI_HOST } from "../src/constants.mjs";
import { NOTICE_ID, NOTICE_KEY, REPO_URL } from "../src/notice-info.mjs";
import { siriBody } from "./helpers.mjs";
import { createLoon, createQuantumultX, createStash } from "./platform-env.mjs";
import { createSurge } from "./surge-env.mjs";

/**
 * 迁移通知：在各工具的模拟环境里跑最终打包出来的脚本，看弹出的内容、点击打开的参数和只弹一次。
 * 模拟环境只验证脚本传给各工具的参数和各自文档、util 的写法对得上，不等于真机验证。
 */
const { outputFiles } = await build({ ...bundleOptions, write: false, logLevel: "silent" });
const code = Object.fromEntries(outputFiles.map(file => [basename(file.path), file.text]));

const ACCOUNT = { url: `https://${OAUTH_HOST}/gateway/oauth2/me`, method: "GET" };
const HOOKS = {
	request: { url: `https://${SIRI_HOST}/v1/sessions/responses`, method: "POST", body: JSON.stringify(siriBody([{ type: "text", text: "嘿Siri你好" }])) },
	account: ACCOUNT,
	web: { url: `https://${OAUTH_HOST}${ENTRY_PATH}`, method: "GET" },
};
const PLATFORMS = [
	["Surge", createSurge, { action: "open-url", url: REPO_URL }],
	["Loon", createLoon, { openUrl: REPO_URL }],
	["Quantumult X", createQuantumultX, { "open-url": REPO_URL }],
	["Stash", createStash, { action: "open-url", url: REPO_URL }],
];

/** 默认的模拟环境已经记着通知看过了；这里删掉标记，模拟刚装好、还没弹过的设备 */
function fresh(make) {
	const env = make();
	env.store.delete(NOTICE_KEY);
	return env;
}

/** 在沙盒里跑一个打包文件，返回 $done 收到的参数 */
function run(env, hook, { url, method, body }) {
	env.done.length = 0;
	const timer = (fn, ms, ...args) => setTimeout(fn, ms, ...args).unref();
	const sandbox = { setTimeout: timer, clearTimeout, ...env.globals, console: { log() {} }, $request: { url, method, headers: {}, body } };
	vm.createContext(sandbox);
	vm.runInContext(code[`SiriLLM.${hook}.js`], sandbox, { filename: hook });
	return env.waitDone();
}

test("迁移通知：每个工具上弹一条，写明新仓库，点击打开新仓库；弹过就不再弹", async () => {
	for (const [name, make, open] of PLATFORMS) {
		const env = fresh(make);
		await run(env, "account", ACCOUNT);
		assert.equal(env.notifications.length, 1, name);
		const [note] = env.notifications;
		assert.deepEqual([note.title, note.subtitle], ["Siri 大模型", "脚本已迁移到新的组织仓库"], name);
		assert.equal(note.body, "自 12 月 16 日起，更新和维护都在 github.com/SirilLM/siri-llm。\n点击这条通知打开。", name);
		assert.deepEqual(JSON.parse(JSON.stringify(note.options)), open, name);
		assert.ok(!/\p{Extended_Pictographic}/u.test(JSON.stringify(note)), `${name} 通知里不能有 emoji`);
		assert.equal(env.store.get(NOTICE_KEY), NOTICE_ID, name);

		await run(env, "account", ACCOUNT);
		assert.equal(env.notifications.length, 1, `${name} 弹过就不再弹`);
	}
});

test("迁移通知：请求、账号、设置面板三个脚本哪个先跑哪个弹，合起来只弹一条", async () => {
	for (const [hook, request] of Object.entries(HOOKS)) {
		const env = fresh(createSurge);
		await run(env, hook, request);
		assert.equal(env.notifications.length, 1, `${hook} 脚本先跑也会弹`);
	}
	const env = fresh(createSurge);
	for (const [hook, request] of Object.entries(HOOKS)) await run(env, hook, request);
	assert.equal(env.notifications.length, 1);
});

test("迁移通知：已经记着看过的设备不弹；记的是别的 id（以后换了新通知）就再弹", async () => {
	const env = createSurge();
	await run(env, "account", ACCOUNT);
	assert.equal(env.notifications.length, 0);

	env.store.set(NOTICE_KEY, "an-older-notice");
	await run(env, "account", ACCOUNT);
	assert.equal(env.notifications.length, 1);
	assert.equal(env.store.get(NOTICE_KEY), NOTICE_ID);
});

test("迁移通知：标记写不进存储就不弹，免得每次都弹", async () => {
	const env = fresh(createSurge);
	env.globals.$persistentStore.write = () => false;
	await run(env, "account", ACCOUNT);
	assert.equal(env.notifications.length, 0);
});

test("迁移通知：通知接口出错，脚本照常交出响应", async () => {
	const env = fresh(createSurge);
	env.globals.$notification.post = () => {
		throw new Error("通知被系统拒绝");
	};
	const out = await run(env, "account", ACCOUNT);
	assert.equal(out.response.status, 200);
});
