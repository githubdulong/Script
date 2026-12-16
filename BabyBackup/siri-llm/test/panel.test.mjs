import assert from "node:assert/strict";
import { test } from "node:test";
import { setInput, surge } from "./surge-global.mjs";
import { resolveConfig } from "../src/config.mjs";
import { describeEntry, describeLast, describeTest, describeTotal, renderPanel, runPanel } from "../src/panel.mjs";
import { argString, startFakeProvider } from "./helpers.mjs";

const GOOD = resolveConfig({ GrokKey: "xai-abcdefghijkl" });
const T = new Date("2026-11-05T03:12:00").getTime();
const rows = panel => panel.content.split("\n");

test("renderPanel：还没有任何记录", () => {
	const panel = renderPanel(GOOD, {});
	assert.equal(panel.title, "Siri 大模型");
	assert.equal(panel.style, "info");
	assert.deepEqual(rows(panel), ["对话  Grok · grok-4.7", "密钥  xai-…ijkl", "绘图  未启用", "最近  还没收到过 Siri 请求", "测试  点刷新按钮试一下"]);
});

test("renderPanel：每一行都是「两个字的标签 + 两个空格 + 内容」，内容自然对齐", () => {
	const full = renderPanel(
		resolveConfig({ GrokKey: "xai-abcdefghijkl", ImageProvider: "grok" }),
		{ last: { ok: true, kind: "text", t: T, ms: 2345, chars: 168, provider: "grok" }, test: { ok: true, t: T, ms: 900, provider: "grok", model: "grok-4.7" }, ok: 3, fail: 1 },
		"¥110.00",
	);
	assert.equal(rows(full).length, 7);
	for (const line of [...rows(full), ...rows(renderPanel(resolveConfig({ Provider: "grok" }), {}))]) assert.match(line, /^\p{Script=Han}{2} {2}\S/u, line);
});

test("renderPanel：有余额就显示，位置在密钥后面", () => {
	assert.deepEqual(rows(renderPanel(GOOD, {}, "¥110.00")).slice(0, 4), ["对话  Grok · grok-4.7", "密钥  xai-…ijkl", "余额  ¥110.00", "绘图  未启用"]);
});

test("renderPanel：最近一次成功（对话 / 绘图）、失败，以及累计次数和颜色", () => {
	const ok = renderPanel(GOOD, { last: { ok: true, kind: "text", t: T, ms: 2345, chars: 168, provider: "grok" }, ok: 12, fail: 1 });
	assert.equal(ok.style, "good");
	assert.equal(rows(ok)[3], "最近  成功 · 11-05 03:12 · 2.3 秒 · 168 字");
	assert.equal(rows(ok).at(-1), "累计  成功 12 次 · 失败 1 次");

	const draw = renderPanel(GOOD, { last: { ok: true, kind: "image", t: T, ms: 14_200, chars: 12, provider: "grok" }, ok: 1 });
	assert.equal(rows(draw)[3], "最近  成功 · 11-05 03:12 · 14.2 秒 · 绘图");

	const bad = renderPanel(GOOD, { last: { ok: false, kind: "text", t: T, ms: 800, chars: 0, error: "上游返回 401：密钥无效", provider: "grok" }, ok: 0, fail: 1 });
	assert.equal(bad.style, "alert");
	assert.equal(rows(bad)[3], "最近  失败 · 11-05 03:12 · 0.8 秒 · 上游返回 401：密钥无效");
});

test("renderPanel：颜色跟最新的一条走；测试结果只对当时的服务商和模型有效", () => {
	const last = { ok: false, kind: "text", t: T, ms: 1, chars: 0, provider: "grok", error: "x" };
	const test = { ok: true, t: T + 60_000, ms: 1200, provider: "grok", model: "grok-4.7" };
	assert.equal(renderPanel(GOOD, { last, test }).style, "good", "测试比失败的请求新，说明已经修好");
	assert.equal(rows(renderPanel(GOOD, { last, test })).at(-1), "测试  成功 · 11-05 03:13 · 1.2 秒");
	assert.equal(rows(renderPanel(GOOD, { test: { ...test, ok: false, error: "超时" } })).at(-1), "测试  失败 · 11-05 03:13 · 1.2 秒 · 超时");

	const other = resolveConfig({ GrokKey: "xai-abcdefghijkl", GrokModel: "grok-3" });
	assert.equal(rows(renderPanel(other, { test })).at(-1), "测试  点刷新按钮试一下");
	// 最近一次请求用的是别的服务商时，要标出来
	assert.match(rows(renderPanel(GOOD, { last: { ...last, ok: true, chars: 5, provider: "claude", label: "Claude" } }))[3], /5 字 · Claude$/);
});

test("renderPanel：配置不对时显示原因，颜色是 error，不显示测试行", () => {
	const panel = renderPanel(resolveConfig({ Provider: "grok" }), {});
	assert.equal(panel.style, "error");
	assert.deepEqual(rows(panel), ["对话  Grok · grok-4.7", "提示  Grok 的密钥（GrokKey）没填。", "最近  还没收到过 Siri 请求"]);
	assert.equal(rows(renderPanel(resolveConfig({ Provider: "bard" }), {}))[0], "对话  还没选好服务商");
});

test("renderPanel：自己搭的中转没填密钥时有说明", () => {
	const cfg = resolveConfig({ Provider: "relay", RelayURL: "https://a.com", RelayModel: "m" });
	assert.equal(rows(renderPanel(cfg, {}))[1], "密钥  未填（自己搭的中转可以不填）");
});

test("renderPanel：绘图一行：已配好显示服务商和模型，没配好说明原因", () => {
	assert.equal(rows(renderPanel(resolveConfig({ GrokKey: "xai-abcdefghijkl", ImageProvider: "grok" }), {}))[2], "绘图  Grok · grok-imagine-image-2.0");
	assert.equal(rows(renderPanel(resolveConfig({ GrokKey: "xai-abcdefghijkl", ImageProvider: "openai" }), {}))[2], "绘图  配置有误：ChatGPT 的密钥（OpenAIKey）没填，画图要用它。");
});

/** 假的 DeepSeek：对话接口回 pong，余额接口回 110 元；官方域名指到它 */
async function fakeDeepSeek(t) {
	const up = await startFakeProvider({
		chat: () => ({ body: { choices: [{ message: { content: "pong" } }] } }),
		other: () => ({ body: { is_available: true, balance_infos: [{ currency: "CNY", total_balance: "110.00" }] } }),
	});
	t.after(() => up.close());
	surge.reset();
	surge.route = url => url.replace("https://api.deepseek.com", up.url);
	return up;
}
const DEEPSEEK = argString({ Provider: "deepseek", DeepSeekKey: "sk-ds-1234567890" });

test("面板脚本：自动刷新不发对话请求（余额有缓存，只查一次）；点刷新按钮才测试，并重新查余额", async t => {
	const up = await fakeDeepSeek(t);
	const chats = () => up.requests.filter(r => r.url.endsWith("/chat/completions")).length;
	const balances = () => up.requests.filter(r => r.url === "/user/balance").length;

	setInput({ argument: DEEPSEEK, trigger: "auto-interval" });
	await runPanel();
	assert.deepEqual([chats(), balances()], [0, 1]);
	assert.match(surge.done[0].content, /余额 {2}¥110\.00/);
	assert.match(surge.done[0].content, /测试 {2}点刷新按钮试一下/);

	setInput({ argument: DEEPSEEK, trigger: "auto-interval" });
	await runPanel();
	assert.deepEqual([chats(), balances()], [0, 1], "再自动刷新一次，不会重复请求");

	setInput({ argument: DEEPSEEK, trigger: "button" });
	await runPanel();
	assert.deepEqual([chats(), balances()], [1, 2]);
	assert.equal(up.requests.find(r => r.url.endsWith("/chat/completions")).body.messages.at(-1).content, "只回复：pong");
	assert.match(surge.done[2].content, /测试 {2}成功/);
	assert.equal(surge.done[2].style, "good");

	setInput({ argument: DEEPSEEK, trigger: "auto-interval" });
	await runPanel();
	assert.deepEqual([chats(), balances()], [1, 2], "测试结果被保存，之后的自动刷新还能看到");
	assert.match(surge.done[3].content, /测试 {2}成功/);
});

test("面板脚本：测试失败会显示原因；配置不对时点刷新也不会发请求", async () => {
	surge.reset();
	setInput({ argument: argString({ Provider: "relay", RelayURL: "http://127.0.0.1:1/v1", RelayModel: "m" }), trigger: "button" });
	await runPanel();
	assert.match(surge.done[0].content, /测试 {2}失败 · .* · 连不上模型服务/);
	assert.equal(surge.done[0].style, "alert");

	surge.reset();
	setInput({ argument: argString({ Provider: "grok" }), trigger: "button" });
	await runPanel();
	assert.equal(surge.calls.length, 0);
	assert.equal(surge.done[0].style, "error");
});

test("面板脚本：不能查余额的服务商没有余额这一行", async () => {
	surge.reset();
	setInput({ argument: argString({ Provider: "claude", ClaudeKey: "sk-ant-abcdefghijk" }), trigger: "auto-interval" });
	await runPanel();
	assert.ok(!surge.done[0].content.includes("余额"));
	assert.equal(surge.calls.length, 0);
});

test("describeLast / describeTest / describeTotal：Surge 面板和设置面板共用的几行说明", () => {
	const last = { ok: true, kind: "text", t: T, ms: 2345, chars: 168, provider: "grok", label: "Grok" };
	assert.equal(describeLast(last, { provider: "grok" }), "成功 · 11-05 03:12 · 2.3 秒 · 168 字");
	assert.equal(describeLast({ ...last, provider: "claude", label: "Claude" }, { provider: "grok" }), "成功 · 11-05 03:12 · 2.3 秒 · 168 字 · Claude", "用的不是当前这家，要标出来");
	assert.equal(describeLast({ ...last, kind: "image" }, { provider: "grok" }), "成功 · 11-05 03:12 · 2.3 秒 · 绘图");
	assert.equal(describeLast({ ...last, ok: false, error: "超时" }, { provider: "grok" }), "失败 · 11-05 03:12 · 2.3 秒 · 超时");
	assert.equal(describeLast({ ...last, ok: false }, { provider: "grok" }), "失败 · 11-05 03:12 · 2.3 秒 · 未知原因");
	assert.equal(describeTest({ ok: true, t: T, ms: 900 }), "成功 · 11-05 03:12 · 0.9 秒");
	assert.equal(describeTest({ ok: false, t: T, ms: 900, error: "密钥无效" }), "失败 · 11-05 03:12 · 0.9 秒 · 密钥无效");
	assert.equal(describeTotal({}), "");
	assert.equal(describeTotal({ ok: 0, fail: 0 }), "");
	assert.equal(describeTotal({ ok: 2 }), "成功 2 次 · 失败 0 次");
	assert.equal(describeTotal({ fail: 1 }), "成功 0 次 · 失败 1 次");
});

test("describeLast：写作工具的创作请求标出「创作」；对话、绘图、失败的写法不变", () => {
	const last = { ok: true, kind: "text", feature: "compose", t: T, ms: 2345, chars: 168, provider: "grok", label: "Grok" };
	assert.equal(describeLast(last, { provider: "grok" }), "成功 · 11-05 03:12 · 2.3 秒 · 创作 · 168 字");
	assert.equal(describeLast({ ...last, feature: "chat" }, { provider: "grok" }), "成功 · 11-05 03:12 · 2.3 秒 · 168 字");
	assert.equal(describeLast({ ...last, feature: undefined }, { provider: "grok" }), "成功 · 11-05 03:12 · 2.3 秒 · 168 字", "以前记下的请求没有 mode，照旧显示");
	assert.equal(describeLast({ ...last, kind: "image", feature: "chat" }, { provider: "grok" }), "成功 · 11-05 03:12 · 2.3 秒 · 绘图");
	assert.equal(describeLast({ ...last, ok: false, error: "超时" }, { provider: "grok" }), "失败 · 11-05 03:12 · 2.3 秒 · 超时");
	assert.equal(describeLast({ ...last, provider: "claude", label: "Claude" }, { provider: "grok" }), "成功 · 11-05 03:12 · 2.3 秒 · 创作 · 168 字 · Claude");
	assert.match(renderPanel(GOOD, { last }).content, /最近 {2}成功 · 11-05 03:12 · 2.3 秒 · 创作 · 168 字/);
});

test("describeLast：Surge 面板里，写作工具标「创作」、视觉智能标「视觉」，Siri 对话什么都不标", () => {
	const last = { ok: true, kind: "text", feature: "vision", t: T, ms: 2345, chars: 168, provider: "grok", label: "Grok" };
	assert.equal(describeLast(last, { provider: "grok" }), "成功 · 11-05 03:12 · 2.3 秒 · 视觉 · 168 字");
	assert.equal(describeLast({ ...last, feature: "compose" }, { provider: "grok" }), "成功 · 11-05 03:12 · 2.3 秒 · 创作 · 168 字");
	assert.equal(describeLast({ ...last, feature: "chat" }, { provider: "grok" }), "成功 · 11-05 03:12 · 2.3 秒 · 168 字");
	assert.equal(describeLast({ ...last, feature: "不认识的" }, { provider: "grok" }), "成功 · 11-05 03:12 · 2.3 秒 · 168 字");
});

test("describeEntry：把一条请求记录整理成设置面板要显示的样子；放行的记录没有耗时；老记录没有功能就当作 Siri 对话", () => {
	assert.deepEqual(describeEntry({ t: T, ok: true, kind: "image", feature: "chat", ms: 14_200, chars: 12, label: "Grok", model: "grok-4.7" }), {
		when: "11-05 03:12",
		feature: "chat",
		pass: false,
		ok: true,
		kind: "image",
		seconds: "14.2 秒",
		chars: 12,
		label: "Grok",
		model: "grok-4.7",
		error: "",
	});
	assert.deepEqual(describeEntry({ t: T, pass: true, feature: "vision" }), { when: "11-05 03:12", feature: "vision", pass: true, ok: false, kind: "text", seconds: "", chars: 0, label: "", model: "", error: "" });
	assert.equal(describeEntry({ t: T, ok: false, ms: 800, error: "超时" }).feature, "chat");
	assert.equal(describeEntry({ t: T, ok: false, ms: 800, error: "超时" }).error, "超时");
	assert.equal(describeEntry({ t: T, ok: true }).seconds, "", "没有耗时就不显示");
});
