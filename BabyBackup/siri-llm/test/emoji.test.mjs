import assert from "node:assert/strict";
import { test } from "node:test";
import { setInput, surge } from "./surge-global.mjs";
import { run as account } from "../src/account.mjs";
import { ARGUMENTS } from "../src/arguments.mjs";
import { bytesToBase64 } from "../src/bytes.mjs";
import { DEFAULT_COMPOSE_PROMPT, DEFAULT_REFINEMENTS, composeSystem } from "../src/compose.mjs";
import { defaultSystemPrompt, resolveConfig } from "../src/config.mjs";
import { run as request } from "../src/main.mjs";
import { renderModule } from "../src/module.mjs";
import { renderPanel, runPanel } from "../src/panel.mjs";
import { run as serveImage } from "../src/serve-image.mjs";
import { run as web } from "../src/web.mjs";
import { buildView } from "../src/web-api.mjs";
import { client } from "../src/web-client.mjs";
import { renderNoticePage, renderPanelPage } from "../src/web-page.mjs";
import { STYLE } from "../src/web-style.mjs";
import { argString, composeBody, fakePng, joinDeltas, parseFrames, siriBody, startFakeProvider } from "./helpers.mjs";

/**
 * 「脚本输出要干净」的保证：模块文字、面板、Siri 里显示的回答、日志里都不能出现 emoji。
 * （util 自带的 Console.info / warn / error 和 done 会加 emoji，所以脚本绕开了它们，见 src/log.mjs。）
 */
const EMOJI = new RegExp(`\\p{Extended_Pictographic}|${String.fromCharCode(0xfe0f)}`, "u");
const noEmoji = (text, where) => assert.ok(!EMOJI.test(text), `${where} 里有 emoji：${[...text].filter(c => EMOJI.test(c)).join("")}`);

test("模块文件和参数说明没有 emoji", () => {
	noEmoji(renderModule({ version: "1", date: "d" }), "模块文件");
	for (const { name, desc } of ARGUMENTS) noEmoji(desc.join("\n"), `参数 ${name} 的说明`);
});

test("内置系统提示词没有 emoji，并且要求模型也不要用", () => {
	for (const canDraw of [true, false]) {
		noEmoji(defaultSystemPrompt(canDraw), "系统提示词");
		assert.match(defaultSystemPrompt(canDraw), /不要使用 emoji/);
	}
});

test("创作：内置提示词、输出格式的要求、默认的修改建议都没有 emoji，并且要求模型也不要用", () => {
	noEmoji(DEFAULT_COMPOSE_PROMPT, "创作提示词");
	noEmoji(composeSystem(DEFAULT_COMPOSE_PROMPT), "创作的系统提示词");
	noEmoji(DEFAULT_REFINEMENTS.join("\n"), "默认的修改建议");
	assert.match(DEFAULT_COMPOSE_PROMPT, /不要使用 emoji/);
});

test("面板在各种状态下都没有 emoji", () => {
	const ready = resolveConfig({ GrokKey: "xai-abcdefghijkl", ImageProvider: "grok" });
	const T = Date.now();
	const states = [
		{},
		{ last: { ok: true, kind: "text", t: T, ms: 1000, chars: 5, provider: "grok" }, ok: 1 },
		{ last: { ok: true, kind: "image", t: T, ms: 9000, chars: 5, provider: "claude", label: "Claude" }, ok: 1 },
		{ last: { ok: false, kind: "text", t: T, ms: 1, chars: 0, error: "出错了", provider: "grok" }, fail: 1, test: { ok: false, t: T, ms: 1, provider: "grok", model: "grok-4", error: "超时" } },
	];
	for (const state of states) {
		noEmoji(renderPanel(ready, state, "¥1.00").content, "面板");
		noEmoji(renderPanel(resolveConfig({ Provider: "grok" }), state).content, "面板（配置不对）");
		noEmoji(renderPanel(resolveConfig({ GrokKey: "k", ImageProvider: "openai" }), state).content, "面板（画图没配好）");
	}
});

test("设置面板：页面、样式、网页端程序、接口返回的内容都没有 emoji", () => {
	const nonce = "0123456789abcdef0123456789abcdef";
	noEmoji(renderPanelPage({ token: "abcdef0123456789", nonce }), "面板页");
	noEmoji(renderNoticePage({ heading: "链接已过期", lines: ["回到 iOS 设置，点千问的「反馈与申诉」。"], nonce }), "提示页");
	noEmoji(STYLE, "样式");
	noEmoji(client.toString(), "网页端程序");

	surge.reset();
	globalThis.$argument = argString({ Provider: "deepseek", DeepSeekKey: "sk-ds-1234567890", ImageProvider: "" });
	noEmoji(JSON.stringify(buildView()), "接口返回的状态");
});

/** 运行时把 console.log 收集起来 */
async function captureLogs(action) {
	const original = console.log;
	const logs = [];
	console.log = (...args) => logs.push(args.join(" "));
	try {
		await action();
	} finally {
		console.log = original;
	}
	return logs;
}

test("Siri 里显示的各种回答（成功、配置错误、请求失败、画图失败）和所有脚本的日志都没有 emoji", async t => {
	const up = await startFakeProvider({
		chat: req => {
			const text = JSON.stringify(req.body);
			if (text.includes("画图成功")) return { body: { choices: [{ message: { content: null, tool_calls: [{ type: "function", function: { name: "generate_image", arguments: JSON.stringify({ prompt: "p", caption: "图说明" }) } }] } }] } };
			if (text.includes("画图失败")) return { body: { choices: [{ message: { content: null, tool_calls: [{ type: "function", function: { name: "generate_image", arguments: JSON.stringify({ prompt: "p", caption: "c" }) } }] } }] } };
			return text.includes("出错") ? { status: 401, body: { error: { message: "密钥无效" } } } : { body: { choices: [{ message: { content: "普通回答" } }] } };
		},
		image: req => (req.body.prompt === "p" && up.fail ? { status: 403, body: { error: { message: "没有权限" } } } : { body: { data: [{ b64_json: bytesToBase64(fakePng(64, 64)) }] } }),
		other: () => ({ body: { is_available: true, balance_infos: [{ currency: "CNY", total_balance: "5.00" }] } }),
	});
	t.after(() => up.close());
	surge.reset();
	surge.route = url => url.replace("https://api.deepseek.com", up.url);

	const logs = await captureLogs(async () => {
		const base = { Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m", RelayKey: "k", LogLevel: "ALL" };
		const answers = [];
		const ask = async (text, args) => {
			surge.done.length = 0;
			setInput({ body: siriBody([{ type: "text", text }]), argument: argString(args) });
			await request();
			const response = surge.done[0].response;
			const frames = parseFrames(response.body);
			answers.push(joinDeltas(frames).json.content);
			return frames;
		};
		await ask("你好", base);
		await ask("出错", base);
		await ask("你好", { Provider: "grok", LogLevel: "ALL" });
		await ask("画图成功", { ...base, ImageProvider: "relay", ImageModel: "img" });
		up.fail = true;
		await ask("画图失败", { ...base, ImageProvider: "relay", ImageModel: "img" });
		for (const answer of answers) noEmoji(answer, "Siri 回答");
		assert.equal(answers.length, 5);

		// 写作工具里的「撰写」：成功、没配好各一次
		for (const args of [base, { Provider: "grok", LogLevel: "ALL" }]) {
			surge.done.length = 0;
			setInput({ body: composeBody([{ type: "text", text: "你好" }]), argument: argString(args) });
			await request();
			noEmoji(joinDeltas(parseFrames(surge.done[0].response.body)).raw, "创作回答");
		}

		// 其余脚本：账号信息、面板（自动 + 点刷新）、本地图片（成功 + 404）
		const deepseek = argString({ Provider: "deepseek", DeepSeekKey: "sk-ds-1234567890", LogLevel: "ALL" });
		setInput({ url: "https://oauth2-open.qianwen.com/gateway/oauth2/me", argument: deepseek });
		await account();
		for (const trigger of ["auto-interval", "button"]) {
			setInput({ argument: deepseek, trigger });
			await runPanel();
			noEmoji(surge.done.at(-1).content, "面板");
		}
		setInput({ url: "https://yabuli-sh-prod.oss-cn-shanghai.aliyuncs.com/yabuli/image-generation/prod/final/siri-llm/00000000000000000000000000000000.png", argument: argString({ LogLevel: "ALL" }) });
		await serveImage();

		// 设置面板：入口、页面、接口（令牌错误时的警告也算）
		setInput({ url: "https://oauth2-open.qianwen.com/gateway/oauth/banned", argument: deepseek });
		await web();
		const link = surge.done.at(-1).response.headers.Location;
		setInput({ url: link, argument: deepseek });
		await web();
		setInput({ url: "https://oauth2-open.qianwen.com/siri-llm/?t=00000000000000000000000000000000", argument: deepseek });
		await web();
		setInput({ url: "https://oauth2-open.qianwen.com/siri-llm/api/state", argument: deepseek, body: "{}", headers: { "x-siri-token": new URL(link).searchParams.get("t"), "sec-fetch-site": "same-origin" } });
		await web();
		noEmoji(surge.done.at(-1).response.body, "面板接口的响应");

		// 放行时的通知：看不懂的请求、脚本出意外各一条
		surge.notifications.length = 0;
		setInput({ body: "不是 JSON", argument: deepseek });
		await request();
		const write = globalThis.$persistentStore.write;
		globalThis.$persistentStore.write = () => {
			throw new Error("存储坏了");
		};
		try {
			setInput({ body: siriBody([{ type: "text", text: "你好" }]), argument: argString({ ...base, LogLevel: "ALL" }) });
			await request();
		} finally {
			globalThis.$persistentStore.write = write;
		}
		assert.equal(surge.notifications.length, 2, "两种放行各弹一条通知");
		noEmoji(JSON.stringify(surge.notifications), "放行通知");
	});

	assert.ok(logs.length >= 8, `日志级别 ALL 时应该有不少日志，实际 ${logs.length} 行`);
	for (const line of logs) noEmoji(line, `日志「${line.slice(0, 40)}」`);
	assert.ok(!logs.some(line => line.includes("执行结束")), "util 的「执行结束」日志带 emoji，已经被屏蔽");
	assert.ok(
		logs.every(line => /^\[(ERROR|WARN|INFO|DEBUG)\]/.test(line) || !line.startsWith("[")),
		"日志统一用 [等级] 开头",
	);
});

test("「当前时间」那一行没有 emoji", async () => {
	const { describeNow } = await import("../src/now.mjs");
	noEmoji(describeNow(new Date(2026, 10, 5, 8, 22)), "当前时间");
});
