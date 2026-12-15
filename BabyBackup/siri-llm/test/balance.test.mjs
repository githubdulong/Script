import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { cachedBalance, getBalance, supportsBalance } from "../src/balance.mjs";
import { resolveConfig } from "../src/config.mjs";
import { startFakeProvider } from "./helpers.mjs";

const deepseek = (key = "sk-ds-1234567890") => resolveConfig({ Provider: "deepseek", DeepSeekKey: key });
const balanceBody = (...infos) => ({ is_available: true, balance_infos: infos });
const cny = total => ({ currency: "CNY", total_balance: total, granted_balance: "0.00", topped_up_balance: total });

/** 启动假的 DeepSeek，并把官方域名指到它 */
async function fakeDeepSeek(t, handler) {
	const up = await startFakeProvider({ other: handler });
	t.after(() => up.close());
	surge.reset();
	surge.route = url => url.replace("https://api.deepseek.com", up.url);
	return up;
}

test("supportsBalance：目前只有 DeepSeek", () => {
	assert.equal(supportsBalance(deepseek()), true);
	assert.equal(supportsBalance(resolveConfig({ GrokKey: "k" })), false);
	assert.equal(supportsBalance(resolveConfig({ Provider: "claude", ClaudeKey: "k" })), false);
});

test("DeepSeek：请求地址与认证头正确，余额格式化成 ¥110.00", async t => {
	const up = await fakeDeepSeek(t, () => ({ body: balanceBody(cny("110.00")) }));
	assert.equal(await getBalance(deepseek()), "¥110.00");
	assert.deepEqual([up.requests[0].method, up.requests[0].url, up.requests[0].headers.authorization], ["GET", "/user/balance", "Bearer sk-ds-1234567890"]);
});

test("DeepSeek：美元、多种币种、余额不足；金额不是数字时当作查询失败", async t => {
	let body;
	await fakeDeepSeek(t, () => ({ body }));
	body = balanceBody({ currency: "USD", total_balance: "1.5" });
	assert.equal(await getBalance(deepseek(), { force: true }), "$1.50");
	body = balanceBody(cny("10"), { currency: "USD", total_balance: "2" });
	assert.equal(await getBalance(deepseek(), { force: true }), "¥10.00 / $2.00");
	body = { is_available: false, balance_infos: [cny("0.00")] };
	assert.equal(await getBalance(deepseek(), { force: true }), "¥0.00（余额不足）");
	body = balanceBody({ currency: "CNY", total_balance: "abc" });
	assert.equal(await getBalance(deepseek(), { force: true }), "¥0.00（余额不足）", "读不出金额，沿用上一次的结果");
});

test("缓存：5 分钟内不重复请求，force 会重新查，过期会重新查，换了密钥不会用到别人的缓存", async t => {
	let amount = "100.00";
	const up = await fakeDeepSeek(t, () => ({ body: balanceBody(cny(amount)) }));
	assert.equal(await getBalance(deepseek()), "¥100.00");
	amount = "90.00";
	assert.equal(await getBalance(deepseek()), "¥100.00", "5 分钟内用缓存");
	assert.equal(up.requests.length, 1);
	assert.equal(await getBalance(deepseek(), { force: true }), "¥90.00");
	assert.equal(up.requests.length, 2);

	const state = JSON.parse(surge.store.get("SiriLLM"));
	state.balance.t -= 6 * 60 * 1000;
	surge.store.set("SiriLLM", JSON.stringify(state));
	amount = "80.00";
	assert.equal(await getBalance(deepseek()), "¥80.00", "缓存过期后重新查");

	amount = "5.00";
	assert.equal(await getBalance(deepseek("sk-another-key-9999")), "¥5.00", "换一把密钥要重新查");
});

test("查询失败时退回上一次的结果；一次都没成功过就返回 undefined；不支持的服务商根本不发请求", async t => {
	let status = 200;
	await fakeDeepSeek(t, () => ({ status, body: status === 200 ? balanceBody(cny("42.00")) : { error: { message: "密钥无效" } } }));
	status = 401;
	assert.equal(await getBalance(deepseek()), undefined);
	status = 200;
	assert.equal(await getBalance(deepseek(), { force: true }), "¥42.00");
	status = 500;
	assert.equal(await getBalance(deepseek(), { force: true }), "¥42.00", "失败时用缓存");

	const before = surge.calls.length;
	assert.equal(await getBalance(resolveConfig({ GrokKey: "k" })), undefined);
	assert.equal(surge.calls.length, before);
});

test("连不上或超时：不抛错，返回缓存或 undefined；策略会传给 Surge", async t => {
	await fakeDeepSeek(t, () => ({ body: balanceBody(cny("1.00")) }));
	surge.route = () => "http://127.0.0.1:1/user/balance";
	assert.equal(await getBalance({ ...deepseek(), policy: "代理组" }), undefined);
	assert.equal(surge.calls.at(-1).policy, "代理组");
});

test("缓存里只存指纹，不存密钥", async t => {
	await fakeDeepSeek(t, () => ({ body: balanceBody(cny("7.00")) }));
	await getBalance(deepseek("sk-secret-abcdef-0123456789"));
	assert.ok(!surge.store.get("SiriLLM").includes("abcdef"));
	assert.ok(!surge.store.get("SiriLLM").includes("secret"));
});

test("cachedBalance：只读缓存、不发请求；换了密钥、不支持的服务商、没有密钥、没有缓存，都是 undefined", async t => {
	const up = await fakeDeepSeek(t, () => ({ body: balanceBody(cny("42.00")) }));
	assert.equal(cachedBalance(deepseek()), undefined, "还没查过");
	await getBalance(deepseek());
	assert.equal(cachedBalance(deepseek()), "¥42.00");
	assert.equal(cachedBalance(deepseek("sk-other-key-0000")), undefined, "缓存是另一把密钥的");
	assert.equal(cachedBalance(resolveConfig({ GrokKey: "k" })), undefined);
	assert.equal(cachedBalance({ ...deepseek(), key: "" }), undefined);
	assert.equal(up.requests.length, 1, "后面没有再发过请求");
});
