import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { bytesToBase64 } from "../src/bytes.mjs";
import { DEFAULT_COMPOSE_PROMPT } from "../src/compose.mjs";
import { defaultSystemPrompt } from "../src/config.mjs";
import { FEATURES, describeFeatures } from "../src/features.mjs";
import { readSettings } from "../src/settings.mjs";
import { recordPass, recordRequest, recordTest } from "../src/state.mjs";
import { DEFAULT_VISION_PROMPT } from "../src/vision.mjs";
import { client } from "../src/web-client.mjs";
import { fakePng, startFakeProvider } from "./helpers.mjs";
import { openPanel } from "./panel-harness.mjs";
import { createDocument, runClient } from "./fake-dom.mjs";

/**
 * 网页端程序的行为测试（测试台见 test/panel-harness.mjs）。
 * 面板一次只画当前这一页，测试台按卡片标题找东西时会自动翻页。
 */

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const RELAY = { Provider: "relay", RelayURL: "http://127.0.0.1:1/v1", RelayModel: "m1" };
const GROK = { Provider: "grok", GrokKey: "xai-abcdefghijkl" };

/** 一条请求记录（默认是 Grok 的一次成功的对话） */
const record = (feature, extra) => ({ ok: true, kind: "text", feature, provider: "grok", label: "Grok", model: "grok-4.7", ms: 2000, chars: 100, ...extra });

/** 面板打开前先放进去的记录：三次真实请求（对话成功 / 创作成功 / 视觉智能失败）+ 一次放行，从旧到新 */
const seedHistory = () => {
	recordRequest(record("chat", { ms: 2000, chars: 168 }));
	recordRequest(record("compose", { ms: 4000, chars: 300 }));
	recordRequest(record("vision", { ok: false, ms: 1000, chars: 0, error: "上游返回 429：请求太频繁" }));
	recordPass("vision");
};

/** 卡片里被按下的分段按钮（内置 / 自定义） */
const pressed = (panel, title) => panel.section(title).findAll(element => element.getAttribute("aria-pressed") === "true").map(element => element.textContent);

// ---------- 启动与概览 ----------

test("启动：先取一次状态（带令牌、不带 cookie），画出概览页和五个导航标签；密钥只显示遮住的样子，每一页里都没有明文", async () => {
	const secret = "sk-secret-0123456789abcdef";
	const panel = await openPanel({ args: { ...RELAY, RelayKey: secret } });
	assert.deepEqual(panel.tabNames(), ["概览", "模型", "提示词", "接管", "设置"]);
	assert.equal(panel.page(), "概览");
	assert.deepEqual(panel.titles(), ["数据", "接管状态", "最近请求"]);
	assert.equal(panel.app.querySelector("h1").textContent, "概览");
	assert.equal(panel.calls.length, 1, "中转查不了余额，只发一次请求");
	assert.deepEqual(panel.calls[0], { action: "state", url: "api/state", body: {}, headers: { "Content-Type": "application/json", "X-Siri-Token": "abc123" }, method: "POST", credentials: "omit" });
	assert.equal(panel.input("对话模型", "密钥").attrs.placeholder, "已填写 sk-s…cdef");
	assert.equal(panel.input("对话模型", "密钥").value, "");
	assert.equal(panel.input("对话模型", "密钥").hasClass("secret"), true, "输入的密钥用圆点遮住");
	for (const name of panel.tabNames()) {
		panel.go(name);
		assert.ok(!panel.dump().includes("0123456789abcdef"), `「${name}」页里出现了密钥`);
	}
	assert.equal(panel.barShown(), false);
});

test("概览：顶部卡片是服务商、模型、状态徽章、密钥、设置页账号名、绘图；配好了是「已就绪」，右上角是「运行中」", async () => {
	const panel = await openPanel({ args: GROK });
	const hero = panel.hero();
	assert.equal(hero.querySelector(".eyebrow").textContent, "Grok");
	assert.equal(hero.querySelector(".big").textContent, "grok-4.7");
	assert.equal(hero.querySelector(".badge").textContent, "已就绪");
	assert.ok(hero.querySelector(".badge").hasClass("good"));
	assert.equal(hero.querySelector(".banner"), null);
	assert.equal(panel.heroValue("密钥"), "已填写 xai-…ijkl");
	assert.equal(panel.heroValue("设置页账号名"), "grok-4.7");
	assert.equal(panel.heroValue("绘图"), "未启用");
	assert.equal(panel.hasHeroRow("余额"), false, "Grok 查不了余额");
	assert.equal(panel.hasHeroRow("最近测试"), false, "还没测过");
	assert.deepEqual(panel.pill(), { text: "运行中", tone: "good" });
	assert.equal(panel.app.querySelector(".sub").textContent, "Grok · grok-4.7");
});

test("概览：没配好时顶部是红色的「未配置」和原因，右上角也是「未配置」；密钥那一行标红", async () => {
	const panel = await openPanel({ args: { Provider: "claude" } });
	const hero = panel.hero();
	assert.equal(hero.querySelector(".badge").textContent, "未配置");
	assert.ok(hero.querySelector(".badge").hasClass("bad"));
	assert.equal(hero.querySelector(".banner").textContent, "Claude 的密钥没填。");
	assert.equal(panel.heroValue("密钥"), "未填写");
	assert.ok(hero.findAll(element => element.hasClass("value") && element.hasClass("bad")).length > 0);
	assert.deepEqual(panel.pill(), { text: "未配置", tone: "bad" });
	assert.equal(panel.app.querySelector(".sub").textContent, "Claude · claude-sonnet-5-5");
});

test("概览：自己搭的中转可以不填密钥，这一行写明「中转可以不填」，不标红", async () => {
	const panel = await openPanel({ args: RELAY });
	assert.equal(panel.heroValue("密钥"), "未填写（中转可以不填）");
	assert.equal(panel.hero().querySelector(".badge").textContent, "已就绪");
});

test("概览：「数据」显示成功率（带进度条和颜色）、请求数、平均耗时；「最近请求」从新到旧，放行的标灰、失败的标红并带原因", async () => {
	const panel = await openPanel({ args: GROK, seed: seedHistory });
	const tiles = panel.tiles();
	assert.deepEqual(Object.keys(tiles), ["成功率", "请求", "余额", "平均耗时"]);
	assert.equal(tiles["成功率"].value, "67%");
	assert.equal(tiles["成功率"].note, "成功 2 次 · 失败 1 次");
	assert.equal(tiles["成功率"].meter.getAttribute("aria-label"), "成功率 67%");
	const [track, fill] = tiles["成功率"].meter.findAll(element => element.tagName === "RECT");
	assert.equal(track.getAttribute("width"), "100%");
	assert.equal(fill.getAttribute("width"), "67%");
	assert.ok(fill.hasClass("warn"), "60% 到 90% 之间是橙色");
	assert.equal(tiles["请求"].value, "3");
	assert.equal(tiles["请求"].note, "原样交给千问 1 次");
	assert.equal(tiles["余额"].value, "—");
	assert.equal(tiles["余额"].note, "这家服务商查不了");
	assert.equal(tiles["平均耗时"].value, "3.0 秒", "只算成功的：(2 秒 + 4 秒) ÷ 2");

	const log = panel.log();
	assert.deepEqual(
		log.map(item => [item.title, item.badge, item.tone]),
		[
			["视觉智能", "放行", "muted"],
			["视觉智能", "失败", "bad"],
			["写作工具", "成功", "good"],
			["Siri 对话", "成功", "good"],
		],
	);
	assert.match(log[0].detail, /^\d\d-\d\d \d\d:\d\d · 原样交给千问$/);
	assert.match(log[1].detail, /^\d\d-\d\d \d\d:\d\d · 1\.0 秒 · grok-4\.7$/);
	assert.equal(log[1].error, "上游返回 429：请求太频繁");
	assert.match(log[3].detail, /^\d\d-\d\d \d\d:\d\d · 2\.0 秒 · 168 字 · grok-4\.7$/);
	assert.equal(log[2].error, "");
	assert.equal(panel.section("最近请求").querySelector(".hint").textContent, "最近 4 条");
});

test("概览：成功率的颜色——90% 以上绿色、60% 以下红色；还没有请求时没有进度条", async () => {
	const rate = async (ok, fail) => {
		const panel = await openPanel({
			args: GROK,
			seed: () => {
				for (let i = 0; i < ok; i++) recordRequest(record("chat"));
				for (let i = 0; i < fail; i++) recordRequest(record("chat", { ok: false, error: "超时" }));
			},
		});
		const { meter, value, note } = panel.tiles()["成功率"];
		return { value, note, tone: meter ? ["good", "warn", "bad"].find(name => meter.findAll(element => element.hasClass("fill"))[0].hasClass(name)) : null };
	};
	assert.deepEqual(await rate(9, 1), { value: "90%", note: "成功 9 次 · 失败 1 次", tone: "good" });
	assert.deepEqual(await rate(1, 1), { value: "50%", note: "成功 1 次 · 失败 1 次", tone: "bad" });
	assert.deepEqual(await rate(0, 0), { value: "—", note: "还没有请求", tone: null });
});

test("概览：请求记录里的文字（失败原因）当文字显示，不会被当成网页代码", async () => {
	const panel = await openPanel({
		args: GROK,
		seed: () => recordRequest(record("chat", { ok: false, error: "<img src=x onerror=alert(1)><script>1</script>" })),
	});
	assert.equal(panel.log()[0].error, "<img src=x onerror=alert(1)><script>1</script>");
	assert.equal(panel.count("IMG"), 0);
	assert.equal(panel.count("SCRIPT"), 0);
});

test("概览：绘图的请求在名字后面标「绘图」；没有记录时显示怎么才会有记录，没有「清除」", async () => {
	const empty = await openPanel({ args: GROK });
	assert.equal(empty.log().length, 0);
	assert.match(empty.section("最近请求").textContent, /还没有请求用 Siri、写作工具或视觉智能问一次，这里就会有记录。/);
	assert.equal(empty.section("最近请求").querySelector(".hint"), null, "没有记录就没有「最近 N 条」");
	assert.equal(
		empty.section("最近请求").findAll(element => element.tagName === "BUTTON").length,
		0,
	);

	const panel = await openPanel({ args: GROK, seed: () => recordRequest(record("chat", { kind: "image", ms: 8600, chars: 0 })) });
	assert.equal(panel.log()[0].title, "Siri 对话 · 绘图");
	assert.match(panel.log()[0].detail, /^\d\d-\d\d \d\d:\d\d · 8\.6 秒 · grok-4\.7$/);
});

test("概览：「最近请求」只列最近的 8 条（记录里最多存 20 条）", async () => {
	const panel = await openPanel({
		args: GROK,
		seed: () => {
			for (let i = 1; i <= 25; i++) recordRequest(record("chat", { chars: i }));
		},
	});
	const log = panel.log();
	assert.equal(log.length, 8);
	assert.match(log[0].detail, /25 字/, "最新的在最上面");
	assert.match(log[7].detail, /18 字/);
	assert.equal(panel.section("最近请求").querySelector(".hint").textContent, "最近 8 条");
	assert.equal(panel.tiles()["请求"].value, "25", "「请求」是累计次数，不受记录条数限制");
});

test("概览：「接管状态」列出四类请求现在开没开（按已保存的）；点「管理」去接管页", async () => {
	const panel = await openPanel({ args: { ...GROK, EnableCompose: "0" } });
	const rows = panel.section("接管状态").findAll(element => element.hasClass("row"));
	assert.deepEqual(
		rows.map(row => [row.querySelector(".label").textContent, row.querySelector(".badge").textContent]),
		[
			["视觉智能", "已开启"],
			["写作工具", "已关闭"],
			["Siri 对话", "已开启"],
			["设置页账号名", "已开启"],
		],
	);
	panel.cardButton("接管状态", "管理").click();
	assert.equal(panel.page(), "接管");
});

test("概览：顶部的「测试连接」用默认问题测一次，转圈时按钮不能再点，结果显示在这张卡片里；「模型设置」跳到模型页", async t => {
	const up = await startFakeProvider({ chat: () => ({ body: { choices: [{ message: { content: "pong" } }] } }) });
	t.after(() => up.close());
	const panel = await openPanel({ args: { Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m1" } });
	panel.button("测试连接").click();
	assert.equal(panel.button("测试连接").disabled, true);
	assert.match(panel.hero().textContent, /正在等待模型回答，最多 50 秒/);
	await panel.settle();
	assert.deepEqual(panel.calls.find(call => call.action === "test").body, { values: {}, prompt: "" });
	assert.equal(panel.hero().querySelector(".reply").textContent, "pong");
	assert.match(panel.hero().querySelector(".meta").textContent,/^成功 · \d+\.\d 秒 · 中转 · m1$/);
	assert.match(panel.heroValue("最近测试"), /^成功 · \d\d-\d\d \d\d:\d\d · \d+\.\d 秒$/);
	assert.equal(panel.button("测试连接").disabled, false);
	panel.button("模型设置").click();
	assert.equal(panel.page(), "模型");
});

test("概览：「最近请求」的「清除」先问一句，点取消什么都不做；确认后清空记录、统计和最近测试，提示「已清除」", async () => {
	const panel = await openPanel({
		args: GROK,
		seed: () => {
			seedHistory();
			recordTest({ ok: true, ms: 900, provider: "grok", model: "grok-4.7" });
		},
	});
	assert.equal(panel.log().length, 4);
	assert.equal(panel.hasHeroRow("最近测试"), true);

	panel.cardButton("最近请求", "清除").click();
	assert.equal(panel.dialog().querySelector("h3").textContent, "清除统计");
	assert.match(panel.dialog().textContent, /清除累计次数、请求记录、最近一次请求和测试结果？/);
	panel.answer("取消");
	assert.equal(panel.dialog(), null);
	assert.equal(panel.log().length, 4);
	assert.ok(!panel.calls.some(call => call.action === "clear-stats"));

	panel.cardButton("最近请求", "清除").click();
	panel.answer("清除");
	await panel.settle();
	assert.equal(panel.calls.at(-1).action, "clear-stats");
	assert.equal(panel.toast().textContent, "已清除");
	assert.equal(panel.dialog(), null);
	assert.equal(panel.log().length, 0);
	assert.match(panel.section("最近请求").textContent, /还没有请求/);
	assert.equal(panel.tiles()["请求"].value, "0");
	assert.equal(panel.tiles()["成功率"].value, "—");
	assert.equal(panel.tiles()["成功率"].meter, null);
	assert.equal(panel.hasHeroRow("最近测试"), false);
});

test("清除统计：顶部卡片里显示着的测试结果也一起清掉", async t => {
	const up = await startFakeProvider({ chat: () => ({ body: { choices: [{ message: { content: "pong" } }] } }) });
	t.after(() => up.close());
	const panel = await openPanel({ args: { Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m1" } });
	panel.button("测试连接").click();
	await panel.settle();
	assert.ok(panel.hero().querySelector(".result"), "先有一个测试结果");
	panel.cardButton("维护", "清除统计").click();
	panel.answer("清除");
	await panel.settle();
	panel.go("概览");
	assert.equal(panel.hero().querySelector(".result"), null);
	assert.equal(panel.hasHeroRow("最近测试"), false);
});

test("余额：DeepSeek 打开页面就自动查一次，点「刷新」再查（查的时候显示「查询中」）；「数据」里的余额同步；其余服务商没有这一行，也不查", async t => {
	const up = await startFakeProvider({ other: () => ({ body: { is_available: true, balance_infos: [{ currency: "CNY", total_balance: "88.80" }] } }) });
	surge.route = url => url.replace("https://api.deepseek.com", up.url);
	t.after(async () => {
		surge.route = url => url;
		await up.close();
	});
	const panel = await openPanel({ args: { Provider: "deepseek", DeepSeekKey: "sk-ds-1234567890abcdef" } });
	assert.deepEqual(
		panel.calls.map(call => call.action),
		["state", "balance"],
		"打开后自动查余额",
	);
	assert.equal(panel.heroValue("余额"), "¥88.80");
	assert.equal(panel.tiles()["余额"].value, "¥88.80");
	assert.equal(panel.tiles()["余额"].note, "在上面可以刷新");
	assert.equal(panel.heroValue("设置页账号名"), "deepseek-flash · ¥88.80");

	panel.button("刷新").click();
	assert.equal(panel.heroValue("余额"), "查询中……");
	await panel.settle();
	assert.equal(panel.calls.at(-1).action, "balance");
	assert.equal(up.requests.length, 2, "点刷新是重新查，不读缓存");
	assert.equal(panel.heroValue("余额"), "¥88.80");

	const claude = await openPanel({ args: { Provider: "claude", ClaudeKey: "sk-ant-abcdefghijk" } });
	assert.equal(claude.hasHeroRow("余额"), false);
	assert.deepEqual(
		claude.calls.map(call => call.action),
		["state"],
	);
});

// ---------- 模型页 ----------

test("对话模型：中转多出「地址」「接口格式」；换服务商后这些行消失，模型栏换成那一家的默认模型；这时有 1 项未保存", async () => {
	const panel = await openPanel({ args: { ...RELAY, RelayKey: "k" } });
	assert.deepEqual(panel.labels("对话模型"), ["服务商", "地址", "接口格式", "模型", "密钥"]);
	assert.equal(panel.input("对话模型", "地址").value, "http://127.0.0.1:1/v1");
	assert.equal(panel.input("对话模型", "模型").value, "m1");
	assert.equal(panel.input("对话模型", "模型").attrs.placeholder, "必填");
	assert.deepEqual(pressed(panel, "对话模型"), ["OpenAI"]);

	panel.cardButton("对话模型", "Claude").click();
	assert.deepEqual(pressed(panel, "对话模型"), ["Claude"]);
	assert.equal(panel.barCount(), "1 项未保存");
	panel.cardButton("对话模型", "OpenAI").click();
	assert.equal(panel.barShown(), false, "改回原值，不再算修改");

	panel.choose(panel.select("对话模型", "服务商"), "grok");
	assert.deepEqual(panel.labels("对话模型"), ["服务商", "模型", "密钥"]);
	assert.equal(panel.input("对话模型", "模型").value, "grok-4.7");
	assert.equal(panel.input("对话模型", "密钥").attrs.placeholder, "必填");
	assert.equal(panel.barShown(), true);
	assert.equal(panel.barCount(), "1 项未保存");
	assert.equal(panel.value("对话模型", "服务商"), "Grok");
	assert.deepEqual(
		panel.select("对话模型", "服务商").children.map(option => option.textContent),
		["Grok", "Claude", "ChatGPT", "Gemini", "DeepSeek", "中转", "+ 添加服务商……"],
	);
	// 换回去，草稿就空了
	panel.choose(panel.select("对话模型", "服务商"), "relay");
	assert.equal(panel.barShown(), false);
	assert.deepEqual(panel.labels("对话模型"), ["服务商", "地址", "接口格式", "模型", "密钥"]);
});

test("编辑和保存：只把改过的项交给保存；改回原值就不算修改；保存后栏收起、顶部和右上角刷新、提示「已保存」", async () => {
	const panel = await openPanel({ args: GROK });
	const model = panel.input("对话模型", "模型");
	panel.type(model, "grok-3");
	assert.equal(panel.barCount(), "1 项未保存");
	panel.type(panel.input("对话模型", "模型"), "grok-4.7");
	assert.equal(panel.barShown(), false, "改回原值，不再算修改");

	panel.type(panel.input("对话模型", "模型"), "grok-3");
	panel.type(panel.input("通用", "最多等待（秒）"), "90");
	assert.equal(panel.barCount(), "2 项未保存", "两项改动在不同的页面，草稿都在");
	panel.button("保存").click();
	await panel.settle();

	const save = panel.calls.find(call => call.action === "save");
	assert.deepEqual(save.body, { set: { GrokModel: "grok-3", Timeout: "90" } });
	assert.deepEqual(readSettings(), { GrokModel: "grok-3", Timeout: "90" });
	assert.equal(panel.barShown(), false);
	assert.equal(panel.toast().textContent, "已保存");
	assert.ok(panel.toast().hasClass("show") && !panel.toast().hasClass("bad"));
	assert.equal(panel.app.querySelector(".sub").textContent, "Grok · grok-3");
	assert.equal(panel.hero().querySelector(".big").textContent, "grok-3");
	assert.equal(panel.input("通用", "最多等待（秒）").value, "90");
	assert.match(panel.section("维护").querySelector(".foot").textContent, /面板里保存了 2 项设置/);
});

test("保存失败（校验不过）：提示原因（红色）、栏不收起、草稿保留；改正后可以再保存", async () => {
	const panel = await openPanel({ args: GROK });
	panel.type(panel.input("通用", "最多等待（秒）"), "5");
	panel.button("保存").click();
	await panel.settle();
	assert.match(panel.toast().textContent, /最多等待的秒数要填 10 到 110/);
	assert.ok(panel.toast().hasClass("bad"));
	assert.equal(panel.barShown(), true);
	assert.deepEqual(readSettings(), {});
	assert.equal(panel.input("通用", "最多等待（秒）").value, "5", "填的内容还在");

	panel.type(panel.input("通用", "最多等待（秒）"), "50");
	panel.button("保存").click();
	await panel.settle();
	assert.equal(panel.toast().textContent, "已保存");
	assert.deepEqual(readSettings(), { Timeout: "50" });
});

test("放弃：草稿清空，输入框回到已保存的值，栏收起；不发保存请求", async () => {
	const panel = await openPanel({ args: GROK });
	panel.type(panel.input("对话模型", "模型"), "乱改的");
	panel.choose(panel.select("通用", "日志等级"), "DEBUG");
	panel.toggle("视觉智能");
	assert.equal(panel.barCount(), "3 项未保存");
	panel.button("放弃").click();
	assert.equal(panel.barShown(), false);
	assert.equal(panel.input("对话模型", "模型").value, "grok-4.7");
	assert.equal(panel.select("通用", "日志等级").value, "WARN");
	assert.equal(panel.isOn("视觉智能"), true);
	assert.ok(!panel.calls.some(call => call.action === "save"));
});

test("密钥：已保存的只显示占位，不动它就不会提交；输入新的才提交；「清除密钥」提交空字符串，保存后变回「必填」", async () => {
	const panel = await openPanel({ args: { Provider: "claude", ClaudeKey: "sk-ant-abcdefghijk" } });
	assert.equal(panel.input("对话模型", "密钥").attrs.placeholder, "已填写 sk-a…hijk");
	panel.type(panel.input("对话模型", "模型"), "claude-opus-5-5");
	panel.button("保存").click();
	await panel.settle();
	assert.deepEqual(panel.calls.find(call => call.action === "save").body, { set: { ClaudeModel: "claude-opus-5-5" } }, "没动密钥，请求里就没有密钥");

	panel.type(panel.input("对话模型", "密钥"), "sk-ant-NEW-000111222");
	assert.equal(panel.barCount(), "1 项未保存");
	assert.equal(panel.hasButton("清除密钥"), true);
	panel.button("保存").click();
	await panel.settle();
	assert.equal(panel.calls.filter(call => call.action === "save")[1].body.set.ClaudeKey, "sk-ant-NEW-000111222");
	assert.equal(panel.input("对话模型", "密钥").attrs.placeholder, "已填写 sk-a…1222");
	assert.ok(!panel.dump().includes("NEW-000111222"), "保存后页面里不留明文");

	panel.button("清除密钥").click();
	assert.equal(panel.input("对话模型", "密钥").attrs.placeholder, "保存后会清除");
	assert.equal(panel.hasButton("清除密钥"), false, "已经要清除了，按钮不再出现");
	assert.equal(panel.barCount(), "1 项未保存");
	panel.button("保存").click();
	await panel.settle();
	assert.equal(panel.calls.filter(call => call.action === "save")[2].body.set.ClaudeKey, "");
	assert.equal(panel.input("对话模型", "密钥").attrs.placeholder, "必填");
	assert.equal(panel.hasButton("清除密钥"), false);
	assert.match(panel.hero().querySelector(".banner").textContent, /Claude 的密钥没填/);
	assert.equal(readSettings().ClaudeKey, "", "清除是保存一个空值，这样模块参数里的密钥也被盖住");
});

test("密钥：输入后又删空，等于没动", async () => {
	const panel = await openPanel({ args: { Provider: "grok" } });
	panel.type(panel.input("对话模型", "密钥"), "xai-abc");
	assert.equal(panel.barShown(), true);
	panel.type(panel.input("对话模型", "密钥"), "");
	assert.equal(panel.barShown(), false);
});

test("测试连接：把草稿和问题交给 Surge，等待时按钮禁用并提示，结果显示耗时和模型的回答（当文字显示）；顶部卡片显示同一个结果", async t => {
	const up = await startFakeProvider({
		chat: () => ({ body: { choices: [{ message: { content: "测试回答 <b>粗体</b><script>1</script>" } }] } }),
	});
	t.after(() => up.close());
	const panel = await openPanel({ args: { Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m1" } });
	panel.type(panel.input("对话模型", "模型"), "draft-model");
	panel.type(panel.area("测试连接"), "你好吗");
	const before = panel.calls.length;
	panel.cardButton("测试连接", "发送测试").click();
	assert.equal(panel.cardButton("测试连接", "发送测试").disabled, true, "测试进行时按钮不能再点");
	assert.match(panel.section("测试连接").textContent, /正在等待模型回答，最多 50 秒/);
	await panel.settle();

	const call = panel.calls[before];
	assert.equal(call.action, "test");
	assert.deepEqual(call.body, { values: { RelayModel: "draft-model" }, prompt: "你好吗" });
	assert.equal(panel.calls.at(-1).action, "state", "测试完重新取一次状态");
	assert.equal(panel.cardButton("测试连接", "发送测试").disabled, false);
	const result = panel.section("测试连接").querySelector(".result");
	assert.ok(result.hasClass("good"));
	assert.match(result.querySelector(".meta").textContent, /^成功 · \d+\.\d 秒 · 中转 · draft-model$/);
	assert.equal(result.querySelector(".reply").textContent, "测试回答 <b>粗体</b><script>1</script>", "模型的回答原样当文字显示");
	assert.equal(panel.count("B"), 0);
	assert.equal(panel.count("SCRIPT"), 0);
	assert.equal(up.requests[0].body.model, "draft-model");
	assert.deepEqual(readSettings(), {}, "测试不保存");
	assert.equal(panel.hero().querySelector(".reply").textContent, "测试回答 <b>粗体</b><script>1</script>");
	assert.equal(panel.hasHeroRow("最近测试"), false, "测的是还没保存的模型，和现在用的不是同一个，所以不显示");
});

test("测试连接：失败时显示红色的原因，「最近测试」也标红；配置不完整时给出原因（不发请求到服务商）", async t => {
	const up = await startFakeProvider({ chat: () => ({ status: 401, body: { error: { message: "密钥无效 <img src=x>" } } }) });
	t.after(() => up.close());
	const panel = await openPanel({ args: { Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m1" } });
	panel.cardButton("测试连接", "发送测试").click();
	await panel.settle();
	let result = panel.section("测试连接").querySelector(".result");
	assert.ok(result.hasClass("bad"));
	assert.match(result.querySelector(".meta").textContent, /^失败 · \d+\.\d 秒 · 中转 · m1$/);
	assert.match(result.querySelector(".reply").textContent, /上游返回 401：密钥无效 <img src=x>/);
	assert.equal(panel.count("IMG"), 0);
	assert.match(panel.heroValue("最近测试"), /^失败 · .* · 上游返回 401/);

	panel.choose(panel.select("对话模型", "服务商"), "claude");
	panel.cardButton("测试连接", "发送测试").click();
	await panel.settle();
	result = panel.section("测试连接").querySelector(".result");
	assert.equal(result.querySelector(".meta").textContent, "失败");
	assert.equal(result.querySelector(".reply").textContent, "Claude 的密钥没填。");
	assert.equal(up.requests.length, 1);
});

test("选择模型：弹出列表（按字母排序），可以搜索，点一下填进模型栏并收起；服务商给的名字当文字显示", async t => {
	const up = await startFakeProvider({ other: () => ({ body: { data: [{ id: "model-b" }, { id: "model-a" }, { id: "<img src=x onerror=alert(1)>" }] } }) });
	t.after(() => up.close());
	const panel = await openPanel({ args: { Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m1" } });
	panel.type(panel.input("对话模型", "密钥"), "key-for-listing");
	const before = panel.calls.length;
	panel.button("选择").click();
	assert.ok(panel.sheet(), "马上弹出，先显示等待");
	assert.match(panel.sheet().textContent, /正在向服务商获取模型列表/);
	await panel.settle();

	assert.deepEqual(panel.calls[before], { action: "models", url: "api/models", body: { values: { RelayKey: "key-for-listing" }, target: "chat" }, headers: panel.calls[before].headers, method: "POST", credentials: "omit" });
	assert.deepEqual(panel.sheetItems(), ["<img src=x onerror=alert(1)>", "model-a", "model-b"]);
	assert.equal(panel.count("IMG"), 0, "模型名里的网页代码没有被执行");

	const search = panel.sheet().querySelector("input");
	panel.type(search, "MODEL-A");
	assert.deepEqual(panel.sheetItems(), ["model-a"], "搜索不分大小写");
	panel.type(search, "没有这个");
	assert.deepEqual(panel.sheetItems(), []);
	assert.match(panel.sheet().textContent, /没有匹配的模型/);
	panel.type(search, "model-");
	panel
		.sheet()
		.findAll(element => element.hasClass("pick") && element.textContent === "model-b")[0]
		.click();
	assert.equal(panel.sheet(), null, "点了就收起");
	assert.equal(panel.input("对话模型", "模型").value, "model-b");
	assert.equal(panel.barCount(), "2 项未保存", "新填的密钥和选的模型都是草稿");
});

test("选择模型：出错时显示原因；点「取消」或点遮罩收起，点弹层里面不收起", async t => {
	const up = await startFakeProvider({ other: () => ({ status: 403, body: { error: { message: "没有权限" } } }) });
	t.after(() => up.close());
	const panel = await openPanel({ args: { Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m1" } });
	panel.go("模型");
	panel.button("选择").click();
	await panel.settle();
	assert.ok(panel.sheet().querySelector(".sheet-note").hasClass("bad"));
	assert.match(panel.sheet().textContent, /上游返回 403：没有权限/);

	panel.sheet().querySelector(".sheet").dispatch("click");
	assert.ok(panel.sheet(), "点弹层里面不收起");
	panel.sheet().dispatch("click", { target: panel.sheet().querySelector(".sheet") });
	assert.ok(panel.sheet(), "点的不是遮罩本身，不收起");
	panel.sheet().dispatch("click");
	assert.equal(panel.sheet(), null, "点遮罩收起");

	panel.button("选择").click();
	await panel.settle();
	panel.button("取消").click();
	assert.equal(panel.sheet(), null);
});

test("绘图：没选服务商时只有一行；选了才出现模型、测试；用同一家的密钥时说明；不同家时多一行密钥", async () => {
	const panel = await openPanel({ args: { Provider: "relay", RelayURL: "http://127.0.0.1:1/v1", RelayModel: "m1", RelayKey: "k", GrokKey: "xai-abcdefghijkl" } });
	assert.deepEqual(panel.labels("绘图"), ["服务商"]);
	assert.equal(panel.value("绘图", "服务商"), "不画图");
	assert.deepEqual(
		panel.select("绘图", "服务商").children.map(option => option.textContent),
		["不画图", "Grok", "ChatGPT", "Gemini", "中转"],
		"只列能画图的",
	);

	panel.choose(panel.select("绘图", "服务商"), "relay");
	assert.deepEqual(panel.labels("绘图"), ["服务商", "模型"]);
	assert.match(panel.section("绘图").querySelector(".foot").textContent, /和对话用的是同一把密钥/);
	assert.equal(panel.hasButton("画一张试试"), true);

	panel.choose(panel.select("绘图", "服务商"), "grok");
	assert.deepEqual(panel.labels("绘图"), ["服务商", "模型", "密钥"]);
	assert.equal(panel.input("绘图", "模型").attrs.placeholder, "grok-imagine-image-2.0");
	assert.equal(panel.input("绘图", "密钥").attrs.placeholder, "已填写 xai-…ijkl");
	assert.ok(!panel.section("绘图").querySelector(".foot").textContent.includes("同一把密钥"));
	assert.equal(panel.hasButton("清除密钥"), true, "Grok 的密钥已保存，可以在这里清除");

	panel.choose(panel.select("绘图", "服务商"), "");
	assert.deepEqual(panel.labels("绘图"), ["服务商"]);
});

test("测试绘图：交出草稿和描述，显示图片（data 地址）、格式、尺寸；失败显示红色原因", async t => {
	const png = fakePng(640, 480, 2048);
	const up = await startFakeProvider({
		chat: () => ({ body: { choices: [{ message: { content: "ok" } }] } }),
		image: req => (req.body.prompt === "boom" ? { status: 500, body: { error: { message: "画图服务挂了" } } } : { body: { data: [{ b64_json: bytesToBase64(png) }] } }),
	});
	t.after(() => up.close());
	const panel = await openPanel({ args: { Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m1", ImageProvider: "relay", ImageModel: "img-1" } });
	panel.type(panel.area("绘图"), "a red fox");
	panel.type(panel.input("绘图", "模型"), "img-draft");
	const before = panel.calls.length;
	panel.button("画一张试试").click();
	assert.match(panel.section("绘图").textContent, /正在等待画图，最多 55 秒/);
	await panel.settle();
	assert.deepEqual(panel.calls[before].body, { values: { ImageModel: "img-draft" }, prompt: "a red fox" });
	assert.equal(up.requests[0].body.model, "img-draft", "画图用的是还没保存的草稿");
	const result = panel.section("绘图").querySelector(".result");
	assert.ok(result.hasClass("good"));
	assert.match(result.querySelector(".meta").textContent, /^成功 · \d+\.\d 秒 · 中转 · img-draft · 640×480 · 2 KB$/);
	assert.equal(result.querySelector("img").attrs.src, `data:image/png;base64,${bytesToBase64(png)}`);

	panel.type(panel.area("绘图"), "boom");
	panel.button("画一张试试").click();
	await panel.settle();
	const failed = panel.section("绘图").querySelector(".result");
	assert.ok(failed.hasClass("bad"));
	assert.match(failed.querySelector(".reply").textContent, /上游返回 500：画图服务挂了/);
	assert.equal(failed.querySelector("img"), null);
});

// ---------- 提示词页 ----------

test("提示词：三份提示词折叠着，只显示「使用内置」还是「自定义」；点开才看到内容；点标题或按回车 / 空格展开收起", async () => {
	const panel = await openPanel({ args: { ...GROK, ComposePrompt: "模块里的创作提示词" } });
	panel.go("提示词");
	assert.deepEqual(panel.titles(), ["Siri 对话提示词", "写作工具提示词", "视觉智能提示词"]);
	const summary = title => [panel.section(title).querySelector(".hint").textContent, panel.section(title).querySelector(".badge").textContent, panel.section(title).querySelector(".card-head").getAttribute("aria-expanded")];
	assert.deepEqual(summary("Siri 对话提示词"), ["使用内置", "内置", "false"]);
	assert.deepEqual(summary("写作工具提示词"), ["自定义 · 9 字", "自定义", "false"], "模块参数里填了，就是自定义");
	assert.deepEqual(summary("视觉智能提示词"), ["使用内置", "内置", "false"]);
	assert.equal(panel.app.findAll(element => element.tagName === "TEXTAREA").length, 0, "折叠着不画内容");

	panel.section("Siri 对话提示词").querySelector(".card-head").click();
	assert.equal(panel.section("Siri 对话提示词").querySelector(".card-head").getAttribute("aria-expanded"), "true");
	assert.ok(panel.section("Siri 对话提示词").hasClass("open"));
	assert.equal(panel.area("Siri 对话提示词").value, defaultSystemPrompt(false));

	const head = () => panel.section("Siri 对话提示词").querySelector(".card-head");
	head().dispatch("keydown", { key: "a" });
	assert.equal(head().getAttribute("aria-expanded"), "true", "别的键不管");
	head().dispatch("keydown", { key: "Enter" });
	assert.equal(head().getAttribute("aria-expanded"), "false");
	head().dispatch("keydown", { key: " " });
	assert.equal(head().getAttribute("aria-expanded"), "true");
});

test("Siri 对话提示词：默认是内置（只读）；切到自定义，直接带出内置内容，没改就不算修改；改了才算，保存；切回内置保存空字符串", async () => {
	const panel = await openPanel({ args: GROK });
	const builtin = defaultSystemPrompt(false);
	panel.go("提示词");
	panel.expand("Siri 对话提示词");
	assert.equal(panel.area("Siri 对话提示词").value, builtin);
	assert.equal(panel.area("Siri 对话提示词").getAttribute("readonly"), "");
	assert.deepEqual(pressed(panel, "Siri 对话提示词"), ["内置"]);

	panel.cardButton("Siri 对话提示词", "自定义").click();
	assert.deepEqual(pressed(panel, "Siri 对话提示词"), ["自定义"]);
	assert.equal(panel.area("Siri 对话提示词").getAttribute("readonly"), null);
	assert.equal(panel.area("Siri 对话提示词").value, builtin, "自定义时先带出内置内容，方便在上面改");
	assert.equal(panel.barShown(), false, "还没改，不算修改");

	panel.type(panel.area("Siri 对话提示词"), '你是"小助手"\n回答要短');
	assert.equal(panel.barCount(), "1 项未保存");
	panel.button("保存").click();
	await panel.settle();
	assert.deepEqual(panel.calls.find(call => call.action === "save").body, { set: { SystemPrompt: '你是"小助手"\n回答要短' } });
	assert.deepEqual(pressed(panel, "Siri 对话提示词"), ["自定义"], "保存后有自定义内容，还是自定义");
	assert.equal(panel.area("Siri 对话提示词").value, '你是"小助手"\n回答要短');
	assert.equal(panel.section("Siri 对话提示词").querySelector(".hint").textContent, "自定义 · 12 字");

	panel.cardButton("Siri 对话提示词", "内置").click();
	assert.equal(panel.area("Siri 对话提示词").value, builtin);
	assert.equal(panel.barCount(), "1 项未保存");
	panel.button("保存").click();
	await panel.settle();
	assert.deepEqual(panel.calls.filter(call => call.action === "save")[1].body, { set: { SystemPrompt: "" } });
	assert.deepEqual(pressed(panel, "Siri 对话提示词"), ["内置"]);
	assert.equal(readSettings().SystemPrompt, "");
});

test("Siri 对话提示词：选了绘图服务商，内置提示词就换成带「画图」说明的那一版", async () => {
	const panel = await openPanel({ args: GROK });
	panel.expand("Siri 对话提示词");
	assert.equal(panel.area("Siri 对话提示词").value, defaultSystemPrompt(false));
	panel.choose(panel.select("绘图", "服务商"), "grok");
	panel.go("提示词");
	assert.equal(panel.area("Siri 对话提示词").value, defaultSystemPrompt(true));
	assert.match(panel.area("Siri 对话提示词").value, /generate_image/);
});

test("写作工具提示词和视觉智能提示词：内置内容、说明各不相同；自定义保存的是 ComposePrompt / VisionPrompt，互不影响", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("提示词");
	panel.expand("写作工具提示词");
	panel.expand("视觉智能提示词");
	assert.equal(panel.area("写作工具提示词").value, DEFAULT_COMPOSE_PROMPT);
	assert.equal(panel.area("写作工具提示词").getAttribute("readonly"), "");
	assert.match(panel.section("写作工具提示词").querySelector(".foot").textContent, /输出格式的要求（正文加三条修改建议）会自动附在后面，不用写/);
	assert.equal(panel.area("视觉智能提示词").value, DEFAULT_VISION_PROMPT);
	assert.match(panel.section("视觉智能提示词").querySelector(".foot").textContent, /给相机识图用，照片会连同提示词一起交给模型/);

	panel.cardButton("写作工具提示词", "自定义").click();
	assert.deepEqual(pressed(panel, "写作工具提示词"), ["自定义"]);
	assert.deepEqual(pressed(panel, "视觉智能提示词"), ["内置"], "点写作工具的按钮，不影响视觉智能");
	assert.equal(panel.area("写作工具提示词").value, DEFAULT_COMPOSE_PROMPT, "先带出内置内容");
	assert.equal(panel.barShown(), false, "还没改，不算修改");
	panel.type(panel.area("写作工具提示词"), "你是写文言文的先生。");

	panel.cardButton("视觉智能提示词", "自定义").click();
	panel.type(panel.area("视觉智能提示词"), "只回答图里有几个人。");
	assert.equal(panel.barCount(), "2 项未保存");
	panel.button("保存").click();
	await panel.settle();
	assert.deepEqual(panel.calls.find(call => call.action === "save").body, { set: { ComposePrompt: "你是写文言文的先生。", VisionPrompt: "只回答图里有几个人。" } });
	assert.deepEqual(readSettings(), { ComposePrompt: "你是写文言文的先生。", VisionPrompt: "只回答图里有几个人。" });
	assert.deepEqual(pressed(panel, "写作工具提示词"), ["自定义"]);
	assert.equal(panel.area("视觉智能提示词").value, "只回答图里有几个人。");

	panel.cardButton("视觉智能提示词", "内置").click();
	assert.equal(panel.area("视觉智能提示词").value, DEFAULT_VISION_PROMPT);
	panel.button("保存").click();
	await panel.settle();
	assert.deepEqual(panel.calls.filter(call => call.action === "save")[1].body, { set: { VisionPrompt: "" } });
	assert.deepEqual(pressed(panel, "视觉智能提示词"), ["内置"]);
	assert.deepEqual(pressed(panel, "写作工具提示词"), ["自定义"]);
});

test("放弃：各份提示词的草稿和「自定义」状态都回到由内容决定", async () => {
	const panel = await openPanel({ args: { ...GROK, ComposePrompt: "模块里的创作提示词" } });
	panel.go("提示词");
	panel.expand("Siri 对话提示词");
	panel.expand("写作工具提示词");
	assert.deepEqual(pressed(panel, "写作工具提示词"), ["自定义"], "模块参数里填了，就是自定义");
	assert.equal(panel.area("写作工具提示词").value, "模块里的创作提示词");
	assert.deepEqual(pressed(panel, "Siri 对话提示词"), ["内置"]);

	panel.cardButton("Siri 对话提示词", "自定义").click();
	panel.type(panel.area("Siri 对话提示词"), "改一下对话的");
	panel.type(panel.area("写作工具提示词"), "改一下创作的");
	assert.equal(panel.barCount(), "2 项未保存");
	panel.button("放弃").click();
	assert.equal(panel.barShown(), false);
	assert.deepEqual(pressed(panel, "Siri 对话提示词"), ["内置"], "放弃后，临时点的「自定义」也回去了");
	assert.equal(panel.area("写作工具提示词").value, "模块里的创作提示词");
	assert.ok(!panel.calls.some(call => call.action === "save"));
});

// ---------- 接管页 ----------

test("接管：四类请求各一张卡片，默认全开；每张写明识别依据、做什么、打开和关闭会怎样；当前状态那一句高亮", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("接管");
	assert.deepEqual(panel.titles(), ["视觉智能", "写作工具", "Siri 对话", "设置页账号名"]);
	assert.match(panel.app.querySelector(".intro").textContent, /这里决定哪些请求交给你的模型。.*User-Agent.*默认全部打开，改完要点「保存」。/);
	for (const item of describeFeatures({})) {
		assert.equal(panel.isOn(item.name), true, item.name);
		const card = panel.section(item.name);
		assert.equal(card.querySelector(".hint").textContent, `识别：${item.basis}`);
		assert.deepEqual(
			card.querySelector(".explain").findAll(element => element.tagName === "P").map(element => element.textContent),
			[item.summary, item.on, item.off],
		);
		assert.deepEqual(panel.activeNote(item.name), [item.on], "打开着，高亮「打开：…」那一句");
	}
	assert.equal(panel.section("视觉智能").querySelector(".hint").textContent, "识别：请求的 User-Agent 以 VisualIntelligence 开头");
	assert.equal(panel.section("设置页账号名").querySelector(".hint").textContent, "识别：请求账号信息的接口");
	assert.equal(panel.barShown(), false);
});

test("接管：模块参数里关掉的，面板里就是关着的，高亮「关闭：…」那一句", async () => {
	const panel = await openPanel({ args: { ...GROK, EnableVision: "0", EnableAccount: "0" } });
	assert.equal(panel.isOn("视觉智能"), false);
	assert.deepEqual(panel.activeNote("视觉智能"), [FEATURES.find(item => item.id === "vision").off]);
	assert.equal(panel.isOn("写作工具"), true);
	assert.equal(panel.isOn("设置页账号名"), false);
	assert.equal(panel.switchOf("视觉智能").getAttribute("role"), "switch");
});

test("接管：点开关只改草稿（栏里多一项）；再点回去就不算修改；保存后右上角、概览里的状态跟着变", async () => {
	const panel = await openPanel({ args: GROK });
	panel.toggle("视觉智能");
	assert.equal(panel.isOn("视觉智能"), false);
	assert.deepEqual(panel.activeNote("视觉智能"), [FEATURES.find(item => item.id === "vision").off]);
	assert.equal(panel.barCount(), "1 项未保存");
	assert.deepEqual(panel.pill(), { text: "运行中", tone: "good" }, "还没保存，实际运行的没变");
	assert.equal(panel.calls.length, 1, "点开关不发请求");

	panel.toggle("视觉智能");
	assert.equal(panel.isOn("视觉智能"), true);
	assert.equal(panel.barShown(), false, "改回原值，不再算修改");

	panel.toggle("写作工具");
	panel.button("保存").click();
	await panel.settle();
	assert.deepEqual(panel.calls.find(call => call.action === "save").body, { set: { EnableCompose: "0" } });
	assert.deepEqual(readSettings(), { EnableCompose: "0" });
	assert.deepEqual(panel.pill(), { text: "部分已关闭", tone: "warn" });
	assert.equal(panel.isOn("写作工具"), false);
	panel.go("概览");
	assert.deepEqual(
		panel.section("接管状态").findAll(element => element.hasClass("badge")).map(element => element.textContent),
		["已开启", "已关闭", "已开启", "已开启"],
	);

	for (const name of ["视觉智能", "Siri 对话", "设置页账号名"]) panel.toggle(name);
	panel.button("保存").click();
	await panel.settle();
	assert.deepEqual(readSettings(), { EnableCompose: "0", EnableVision: "0", EnableChat: "0", EnableAccount: "0" });
	assert.deepEqual(panel.pill(), { text: "已全部关闭", tone: "warn" });

	panel.toggle("Siri 对话");
	panel.button("保存").click();
	await panel.settle();
	assert.equal(readSettings().EnableChat, "1", "重新打开，保存的是 1");
	assert.deepEqual(panel.pill(), { text: "部分已关闭", tone: "warn" });
});

// ---------- 设置页 ----------

test("通用设置：日志等级默认显示「警告（默认）」，选项保存的是英文等级；等待秒数、账号名有默认提示", async () => {
	const panel = await openPanel({ args: { ...GROK, LogLevel: "" } });
	assert.equal(panel.value("通用", "日志等级"), "警告（默认）");
	assert.equal(panel.select("通用", "日志等级").value, "WARN");
	panel.choose(panel.select("通用", "日志等级"), "DEBUG");
	panel.button("保存").click();
	await panel.settle();
	assert.deepEqual(readSettings(), { LogLevel: "DEBUG" });
	assert.equal(panel.value("通用", "日志等级"), "调试");
	assert.equal(panel.input("通用", "最多等待（秒）").attrs.placeholder, "60");
	assert.equal(panel.input("通用", "账号名").value, "{model} · {balance}");
});

test("维护：「恢复为模块参数」先确认，点取消什么都不做；确认后清掉保存的设置和草稿；「清除统计」同理", async () => {
	const panel = await openPanel({ args: { ...GROK, GrokModel: "module-model" } });
	panel.type(panel.input("对话模型", "模型"), "panel-model");
	panel.button("保存").click();
	await panel.settle();
	panel.type(panel.input("通用", "回答长度上限"), "100");

	panel.cardButton("维护", "恢复为模块参数").click();
	assert.equal(panel.dialog().querySelector("h3").textContent, "恢复为模块参数");
	assert.match(panel.dialog().textContent, /清掉面板里保存的设置，改用 Surge 模块参数里填的值？\n自定义服务商会保留。/);
	panel.answer("取消");
	panel.cardButton("维护", "清除统计").click();
	assert.match(panel.dialog().textContent, /清除累计次数/);
	panel.answer("取消");
	await panel.settle();
	assert.ok(!panel.calls.some(call => call.action === "reset" || call.action === "clear-stats"), "点了取消，不发请求");
	assert.deepEqual(readSettings(), { GrokModel: "panel-model" });
	assert.equal(panel.barCount(), "1 项未保存");

	panel.cardButton("维护", "恢复为模块参数").click();
	panel.answer("恢复");
	await panel.settle();
	assert.equal(panel.calls.at(-1).action, "reset");
	assert.deepEqual(readSettings(), {});
	assert.equal(panel.input("对话模型", "模型").value, "module-model");
	assert.equal(panel.barShown(), false, "草稿也清掉了");
	assert.equal(panel.toast().textContent, "已恢复");
	assert.match(panel.section("维护").querySelector(".foot").textContent, /还没有在面板里保存过设置/);

	panel.cardButton("维护", "清除统计").click();
	panel.answer("清除");
	await panel.settle();
	assert.equal(panel.calls.at(-1).action, "clear-stats");
	assert.equal(panel.toast().textContent, "已清除");
});

test("维护：另一份配置的叫法跟着工具走——Surge 模块参数、Loon 插件参数、Stash 覆写参数，Quantumult X 没有就叫默认值", async () => {
	for (const [app, name, reset] of [
		["Surge", "模块参数", "改用 Surge 模块参数里填的值"],
		["Loon", "插件参数", "改用 Loon 插件参数里填的值"],
		["Stash", "覆写参数", "改用 Stash 覆写参数里填的值"],
		["Quantumult X", "默认值", "恢复成默认值"],
	]) {
		const panel = await openPanel({ args: GROK, app });
		assert.match(panel.section("维护").querySelector(".foot").textContent, new RegExp(`现在用的都是${name}。`), app);
		panel.cardButton("维护", `恢复为${name}`).click();
		assert.equal(panel.dialog().querySelector("h3").textContent, `恢复为${name}`, app);
		assert.ok(panel.dialog().textContent.includes(`清掉面板里保存的设置，${reset}？`), app);
	}
});

test("确认框：点遮罩（框外面）等于取消，点框里面不关", async () => {
	const panel = await openPanel({ args: GROK });
	panel.cardButton("维护", "恢复为模块参数").click();
	panel.dialog().dispatch("click");
	assert.ok(panel.dialog(), "点框里面不关");
	panel.layer.querySelector(".mask").dispatch("click", { target: panel.dialog() });
	assert.ok(panel.dialog(), "点的不是遮罩本身，也不关");
	panel.layer.querySelector(".mask").dispatch("click");
	assert.equal(panel.dialog(), null);
	await panel.settle();
	assert.ok(!panel.calls.some(call => call.action === "reset"));
});

test("关于：开发版（没打包时没有版本号）；说明接管的请求在本地处理", async () => {
	const panel = await openPanel({ args: GROK });
	assert.equal(panel.value("关于", "版本"), "开发版");
	assert.equal(panel.value("关于", "运行位置"), "你的手机（Surge 本地）");
	assert.match(panel.section("关于").querySelector(".foot").textContent, /接管的请求在手机本地处理，不会发给千问。\n只有你选的模型服务商会收到问题。/);
});

// ---------- 换页、过期、连不上 ----------

test("换页：草稿不会丢，标题和高亮的标签跟着变；只画当前这一页的卡片", async () => {
	const panel = await openPanel({ args: GROK });
	panel.type(panel.input("通用", "最多等待（秒）"), "90");
	assert.equal(panel.page(), "设置");
	assert.equal(panel.app.querySelector("h1").textContent, "设置");
	assert.deepEqual(panel.titles(), ["通用", "维护", "关于"]);
	assert.equal(panel.app.findAll(element => element.tagName === "SECTION").length, 3);

	panel.go("模型");
	assert.equal(panel.page(), "模型");
	assert.equal(panel.app.querySelector("h1").textContent, "模型");
	assert.deepEqual(panel.titles(), ["对话模型", "测试连接", "绘图"]);
	assert.equal(panel.barCount(), "1 项未保存", "草稿还在");
	assert.equal(panel.tabNames().length, 5);

	panel.go("设置");
	assert.equal(panel.input("通用", "最多等待（秒）").value, "90", "回来，填的内容还在");
});

test("链接过期（接口回 401）：整个页面换成「链接已过期」，保存栏和所有设置项都不再显示", async () => {
	const panel = await openPanel({ args: GROK });
	panel.type(panel.input("对话模型", "模型"), "x");
	panel.net.expired = true;
	panel.button("保存").click();
	await panel.settle();
	assert.equal(panel.app.querySelector("h1").textContent, "链接已过期");
	assert.match(panel.app.textContent, /点千问的「反馈与申诉」/);
	assert.equal(panel.barShown(), false);
	assert.equal(panel.hasButton("保存"), true, "保存栏的按钮还在，但栏已经收起");
	assert.equal(panel.titles().length, 0);
	assert.deepEqual(readSettings(), {});
});

test("链接过期时正在进行的操作不会出错：测试到一半过期，页面直接换成「链接已过期」；弹着的模型列表也收起", async () => {
	const panel = await openPanel({ args: GROK });
	panel.net.expired = true;
	panel.button("测试连接").click();
	await panel.settle();
	assert.equal(panel.app.querySelector("h1").textContent, "链接已过期");

	const second = await openPanel({ args: GROK });
	second.go("模型");
	second.net.expired = true;
	second.button("选择").click();
	assert.ok(second.sheet());
	await second.settle();
	assert.equal(second.sheet(), null, "过期了，弹层跟着收起");
	assert.equal(second.app.querySelector("h1").textContent, "链接已过期");
});

test("一打开就过期，或者连不上 Surge：页面显示原因，不会一片空白", async () => {
	surge.reset();
	const expired = await (async () => {
		const document = createDocument();
		const fetch = async () => ({ status: 401, json: async () => ({ ok: false, error: "链接已过期，请回到设置里重新打开。" }) });
		runClient(client, { token: "abc123", document, fetch });
		await sleep(5);
		return document.containers.app;
	})();
	assert.equal(expired.querySelector("h1").textContent, "链接已过期");

	const offline = await (async () => {
		const document = createDocument();
		const fetch = async () => {
			throw new TypeError("Failed to fetch");
		};
		runClient(client, { token: "abc123", document, fetch });
		await sleep(5);
		return document.containers.app;
	})();
	assert.equal(offline.querySelector("h1").textContent, "打不开");
	assert.match(offline.textContent, /连不上 Surge。请确认 Surge 正在运行/);

	const broken = await (async () => {
		const document = createDocument();
		const fetch = async () => ({ status: 200, json: async () => Promise.reject(new Error("坏的")) });
		runClient(client, { token: "abc123", document, fetch });
		await sleep(5);
		return document.containers.app;
	})();
	assert.match(broken.textContent, /返回的内容看不懂/);
});

test("等数据回来之前先显示「正在载入」，不是一片空白", async () => {
	const document = createDocument();
	runClient(client, { token: "abc123", document, fetch: () => new Promise(() => {}) });
	assert.equal(document.containers.app.querySelector("h1").textContent, "正在载入");
	assert.match(document.containers.app.textContent, /稍等一下/);
});
