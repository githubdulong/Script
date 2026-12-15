import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { TOKEN_TTL, checkToken, issueToken, randomToken } from "../src/web-auth.mjs";

const T0 = new Date("2026-11-05T08:00:00").getTime();
const stored = () => JSON.parse(surge.store.get("SiriLLMPanelToken"));

test("randomToken：默认 32 个十六进制字符，每次都不同", () => {
	const tokens = Array.from({ length: 50 }, () => randomToken());
	for (const token of tokens) assert.match(token, /^[0-9a-f]{32}$/);
	assert.equal(new Set(tokens).size, 50);
	assert.match(randomToken(4), /^[0-9a-f]{8}$/);
});

test("randomToken：优先用系统的安全随机数；环境里没有时退回 Math.random，仍然是合规的令牌", () => {
	const calls = [];
	const source = {
		getRandomValues: array => {
			calls.push(array.length);
			array.fill(0xab);
		},
	};
	assert.equal(randomToken(3, source), "ababab");
	assert.deepEqual(calls, [3]);
	assert.match(randomToken(16, {}), /^[0-9a-f]{32}$/);
	assert.match(randomToken(16, null), /^[0-9a-f]{32}$/);
	assert.match(randomToken(16, undefined), /^[0-9a-f]{32}$/);
});

test("issueToken：第一次生成并保存；有效期内再来沿用同一个（之前的链接不会作废），并顺延有效期", () => {
	surge.reset();
	const first = issueToken(T0);
	assert.match(first, /^[0-9a-f]{32}$/);
	assert.deepEqual(stored(), { token: first, t: T0 });
	assert.equal(issueToken(T0 + 60_000), first);
	assert.equal(stored().t, T0 + 60_000);
});

test("issueToken：超过有效期没人用就换新的；时钟倒退（时间戳在未来）也不信任旧的", () => {
	surge.reset();
	const old = issueToken(T0);
	const fresh = issueToken(T0 + TOKEN_TTL);
	assert.notEqual(fresh, old);
	assert.deepEqual(stored(), { token: fresh, t: T0 + TOKEN_TTL });
	assert.notEqual(issueToken(T0 + TOKEN_TTL - 1000 * 3600), fresh, "保存的时间在未来，当作无效");
});

test("issueToken：存储里是乱七八糟的东西时也能生成新令牌", () => {
	for (const garbage of ["", "oops", "123", JSON.stringify({ token: "", t: T0 }), JSON.stringify({ token: "abc" }), JSON.stringify({ token: 5, t: T0 }), JSON.stringify([1, 2])]) {
		surge.reset();
		surge.store.set("SiriLLMPanelToken", garbage);
		assert.match(issueToken(T0), /^[0-9a-f]{32}$/, garbage);
	}
});

test("checkToken：只有正确且没过期的令牌能通过，通过后顺延有效期", () => {
	surge.reset();
	const token = issueToken(T0);
	assert.equal(checkToken(token, T0 + 1000), true);
	assert.equal(stored().t, T0 + 1000);
	assert.equal(checkToken(token, T0 + 1000 + TOKEN_TTL - 1), true, "用一次顺延一次");
	assert.equal(checkToken(token, T0 + 1000 + TOKEN_TTL - 1 + TOKEN_TTL), false, "两小时没用就过期");
});

test("checkToken：错的、空的、不是文字的、长度不对的、大小写不对的都不通过，也不会顺延有效期", () => {
	surge.reset();
	const token = issueToken(T0);
	const before = JSON.stringify(stored());
	const wrongSameLength = (token[0] === "0" ? "1" : "0") + token.slice(1);
	for (const bad of [undefined, null, "", 0, {}, [token], "x", token.slice(1), token.slice(0, -1), token.slice(0, 8), `${token}0`, wrongSameLength, token.toUpperCase().replace(/[0-9]/g, "A")]) {
		assert.equal(checkToken(bad, T0 + 5000), false, String(bad));
	}
	assert.equal(JSON.stringify(stored()), before);
});

test("checkToken：还没发过令牌 / 令牌被清掉后，什么都通不过", () => {
	surge.reset();
	assert.equal(checkToken("", T0), false);
	assert.equal(checkToken("abc", T0), false);
	const token = issueToken(T0);
	surge.store.delete("SiriLLMPanelToken");
	assert.equal(checkToken(token, T0), false);
});

test("令牌换新之后，旧令牌立刻失效", () => {
	surge.reset();
	const old = issueToken(T0);
	const fresh = issueToken(T0 + TOKEN_TTL + 1);
	assert.equal(checkToken(old, T0 + TOKEN_TTL + 2), false);
	assert.equal(checkToken(fresh, T0 + TOKEN_TTL + 2), true);
});
