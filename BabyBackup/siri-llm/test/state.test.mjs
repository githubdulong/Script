import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { CHUNK_CHARS, KEEP_HISTORY, MAX_CHUNKS, loadImage, readState, recordPass, recordRequest, recordTest, resetStats, saveBalance, saveImage } from "../src/state.mjs";

const ID = "a".repeat(32);
const imageKeys = () => [...surge.store.keys()].filter(key => key.startsWith("SiriLLMImage_")).sort();
const GROUPS = ["QUJD", "REVG", "R0hJ", "SktM"];
/** 凑一段 chunks 块的 base64：每块内容不同（好查拼接顺序），最后一块不满 */
const fakeB64 = chunks => GROUPS.slice(0, chunks).map((group, i) => group.repeat(i < chunks - 1 ? CHUNK_CHARS / 4 : 5)).join("");

test("readState：没有数据、数据不是对象时给空对象", () => {
	surge.reset();
	assert.deepEqual(readState(), {});
	for (const garbage of ["", "oops", "5", "null"]) {
		surge.store.set("SiriLLM", garbage);
		assert.deepEqual(readState(), {}, garbage);
	}
});

test("recordRequest：累加成功和失败次数，记下最近一次（错误说明最多 200 字）", () => {
	surge.reset();
	recordRequest({ ok: true, kind: "text", ms: 10, chars: 5 });
	recordRequest({ ok: false, kind: "image", ms: 20, chars: 0, error: "错".repeat(500) });
	const state = readState();
	assert.deepEqual([state.ok, state.fail], [1, 1]);
	assert.equal(state.last.kind, "image");
	assert.equal(state.last.error.length, 200);
	assert.ok(state.last.t > 0);
});

test("recordTest：只存结果的几项，多余的字段（比如模型的回答）不存；错误说明最多 200 字；不计入累计次数", () => {
	surge.reset();
	recordTest({ ok: true, ms: 800, provider: "grok", model: "grok-4", reply: "不该被存下来的回答", extra: 1 });
	let state = readState();
	assert.deepEqual(Object.keys(state.test).sort(), ["error", "model", "ms", "ok", "provider", "t"].filter(key => key !== "error").sort());
	assert.equal(state.test.ok, true);
	assert.ok(!JSON.stringify(state).includes("不该被存下来"));
	assert.equal(state.ok, undefined);
	recordTest({ ok: false, ms: 5, provider: "grok", model: "grok-4", error: "错".repeat(300) });
	state = readState();
	assert.equal(state.test.error.length, 200);
});

test("resetStats：清掉累计次数、最近一次请求和测试结果；余额缓存和已生成的图片不动", () => {
	surge.reset();
	recordRequest({ ok: true, kind: "text", ms: 10, chars: 5 });
	recordTest({ ok: true, ms: 800, provider: "grok", model: "grok-4" });
	saveBalance({ id: "deepseek:abc", text: "¥1.00" });
	saveImage({ id: "a".repeat(32), mime: "image/png", b64: "QUJD" });
	resetStats();
	const state = readState();
	assert.deepEqual([state.ok, state.fail, state.last, state.test], [0, 0, undefined, undefined]);
	assert.equal(state.balance.text, "¥1.00");
	assert.deepEqual(state.images, [{ id: ID, n: 1 }]);
	resetStats();
	assert.deepEqual([readState().ok, readState().fail], [0, 0], "重复清除也没问题");
});

test("recordRequest：每次都记进请求记录，最新的在最前面，最多留 20 条；记录里带着功能", () => {
	surge.reset();
	for (let i = 0; i < 25; i++) recordRequest({ ok: i % 5 !== 0, kind: "text", feature: i % 2 ? "compose" : "chat", ms: i, chars: i });
	const state = readState();
	assert.equal(state.history.length, KEEP_HISTORY);
	assert.equal(KEEP_HISTORY, 20);
	assert.deepEqual([state.history[0].ms, state.history[0].feature, state.history.at(-1).ms], [24, "chat", 5], "最新的在最前面，最老的被挤掉");
	assert.deepEqual(state.last, state.history[0]);
	assert.deepEqual([state.ok, state.fail], [20, 5], "累计次数不受 20 条的限制");
});

test("recordPass：只累加放行次数、留一条记录；不算成功也不算失败，也不动「最近一次请求」", () => {
	surge.reset();
	recordRequest({ ok: true, kind: "text", feature: "chat", ms: 5, chars: 1 });
	recordPass("vision");
	recordPass("compose");
	const state = readState();
	assert.deepEqual([state.ok, state.fail, state.passed], [1, 0, 2]);
	assert.deepEqual(
		state.history.map(entry => [entry.pass ?? false, entry.feature]),
		[
			[true, "compose"],
			[true, "vision"],
			[false, "chat"],
		],
	);
	assert.equal(state.last.feature, "chat", "最近一次请求仍是上一次真正处理过的");
	assert.ok(state.history[0].t > 0);
});

test("resetStats：放行次数和请求记录也一起清掉", () => {
	surge.reset();
	recordRequest({ ok: true, kind: "text", ms: 1, chars: 1 });
	recordPass("chat");
	resetStats();
	const state = readState();
	assert.deepEqual([state.ok, state.fail, state.passed, state.history], [0, 0, 0, undefined]);
	recordPass("chat");
	assert.equal(readState().history.length, 1, "清掉之后能重新记");
});

test("记录坏了（不是数组）也不报错，重新开始记", () => {
	surge.reset();
	surge.store.set("SiriLLM", JSON.stringify({ history: "坏的", ok: 1 }));
	recordRequest({ ok: true, kind: "text", ms: 1, chars: 1 });
	assert.equal(readState().history.length, 1);
	surge.store.set("SiriLLM", JSON.stringify({ history: { a: 1 } }));
	recordPass("compose");
	assert.equal(readState().history.length, 1);
});

test("saveImage / loadImage：大图拆成几块存（每块不超过 Surge 的 4MB），读回来一字节不差", () => {
	surge.reset();
	const b64 = fakeB64(3);
	saveImage({ id: ID, mime: "image/jpeg", b64 });
	assert.deepEqual(imageKeys(), [`SiriLLMImage_${ID}`, `SiriLLMImage_${ID}_1`, `SiriLLMImage_${ID}_2`]);
	assert.deepEqual(JSON.parse(surge.store.get(`SiriLLMImage_${ID}`)), { mime: "image/jpeg", b64: b64.slice(0, CHUNK_CHARS), parts: 3 });
	assert.deepEqual(loadImage(ID), { mime: "image/jpeg", b64 });
	assert.deepEqual(readState().images, [{ id: ID, n: 1 + 2 }]);
});

test("saveImage：刚好一块不多拆，多一点才拆成两块，最大的图正好 MAX_CHUNKS 块", () => {
	for (const [chars, count] of [
		[CHUNK_CHARS, 1],
		[CHUNK_CHARS + 4, 2],
		[CHUNK_CHARS * MAX_CHUNKS, MAX_CHUNKS],
	]) {
		surge.reset();
		saveImage({ id: ID, mime: "image/png", b64: "QUJD".repeat(chars / 4) });
		assert.equal(imageKeys().length, count, String(chars));
		assert.equal(loadImage(ID).b64.length, chars);
	}
});

test("loadImage：一块的图片和旧版本存的格式一样（没有 parts），照样读得出来", () => {
	surge.reset();
	saveImage({ id: ID, mime: "image/png", b64: "QUJD" });
	assert.deepEqual(JSON.parse(surge.store.get(`SiriLLMImage_${ID}`)), { mime: "image/png", b64: "QUJD" });
	surge.store.set(`SiriLLMImage_${"b".repeat(32)}`, JSON.stringify({ mime: "image/webp", b64: "REVG" }));
	assert.deepEqual(loadImage("b".repeat(32)), { mime: "image/webp", b64: "REVG" });
});

test("loadImage：缺了一块、块的内容坏了、parts 不合理，都当作没有这张图", () => {
	surge.reset();
	assert.equal(loadImage(ID), null);
	saveImage({ id: ID, mime: "image/png", b64: fakeB64(2) });
	surge.store.delete(`SiriLLMImage_${ID}_1`);
	assert.equal(loadImage(ID), null);
	surge.store.set(`SiriLLMImage_${ID}_1`, "不是 JSON");
	assert.equal(loadImage(ID), null);
	for (const parts of [0, -1, 1.5, "2", MAX_CHUNKS + 1]) {
		surge.store.set(`SiriLLMImage_${ID}`, JSON.stringify({ mime: "image/png", b64: "QUJD", parts }));
		assert.equal(loadImage(ID), null, String(parts));
	}
});

test("saveImage：有一块写不进去时撤回已经写的，不留残块、不进图片列表，并说明原因", () => {
	surge.reset();
	const kept = "b".repeat(32);
	saveImage({ id: kept, mime: "image/png", b64: "QUJD" });
	const write = globalThis.$persistentStore.write;
	globalThis.$persistentStore.write = (data, key) => (key.endsWith("_2") ? false : write(data, key));
	try {
		assert.throws(() => saveImage({ id: ID, mime: "image/png", b64: fakeB64(3) }), /没能写进 Surge 本地存储/);
	} finally {
		globalThis.$persistentStore.write = write;
	}
	assert.deepEqual(imageKeys(), [`SiriLLMImage_${kept}`]);
	assert.deepEqual(readState().images, [{ id: kept, n: 1 }]);
});

test("saveImage：淘汰旧图时把它的所有块一起删掉；所有图加起来超过 6 块也淘汰最旧的", () => {
	surge.reset();
	const [a, b, c] = ["a", "b", "c"].map(char => char.repeat(32));
	saveImage({ id: a, mime: "image/png", b64: fakeB64(3) });
	saveImage({ id: b, mime: "image/png", b64: fakeB64(3) });
	assert.deepEqual(readState().images, [{ id: a, n: 3 }, { id: b, n: 3 }], "正好 6 块，不淘汰");
	saveImage({ id: c, mime: "image/png", b64: "QUJD" });
	assert.deepEqual(readState().images, [{ id: b, n: 3 }, { id: c, n: 1 }], "7 块了，最旧的整张删掉");
	assert.deepEqual(imageKeys(), [`SiriLLMImage_${b}`, `SiriLLMImage_${b}_1`, `SiriLLMImage_${b}_2`, `SiriLLMImage_${c}`]);
	assert.equal(loadImage(a), null);
});

test("saveImage：旧版本留下的图片列表（只有 ID）也认，淘汰时照样删", () => {
	surge.reset();
	const old = "d".repeat(32);
	surge.store.set(`SiriLLMImage_${old}`, JSON.stringify({ mime: "image/png", b64: "QUJD" }));
	surge.store.set("SiriLLM", JSON.stringify({ images: [old] }));
	saveImage({ id: ID, mime: "image/png", b64: "QUJD" });
	assert.deepEqual(readState().images, [{ id: old, n: 1 }, { id: ID, n: 1 }]);
	for (let i = 0; i < 4; i++) saveImage({ id: String(i).repeat(32), mime: "image/png", b64: "QUJD" });
	assert.equal(readState().images.length, 5);
	assert.equal(surge.store.has(`SiriLLMImage_${old}`), false);
});
