import assert from "node:assert/strict";
import { test } from "node:test";
import { setInput, surge } from "./surge-global.mjs";
import { run as account } from "../src/account.mjs";
import { run as request } from "../src/main.mjs";
import { runPanel } from "../src/panel.mjs";
import { clearSettings, loadArgs, readSettings, saveSettings } from "../src/settings.mjs";
import { argString, joinDeltas, parseFrames, reply, siriBody, startUpstream } from "./helpers.mjs";

const KEY = "SiriLLMSettings";
const saveRaw = value => surge.store.set(KEY, typeof value === "string" ? value : JSON.stringify(value));

test("readSettings：没存过是空对象；存过的原样读出；不是对象、数组、乱码都当没有；非文字的值被丢掉", () => {
	surge.reset();
	assert.deepEqual(readSettings(), {});
	saveRaw({ GrokModel: "grok-4", SystemPrompt: "你好" });
	assert.deepEqual(readSettings(), { GrokModel: "grok-4", SystemPrompt: "你好" });
	for (const garbage of ["", "not json", "123", "null", "[1,2]", '"text"']) {
		saveRaw(garbage);
		assert.deepEqual(readSettings(), {}, garbage);
	}
	saveRaw({ A: "ok", B: 5, C: null, D: { x: 1 }, E: [], F: "" });
	assert.deepEqual(readSettings(), { A: "ok", F: "" });
});

test("loadArgs：模块参数在下，面板里保存的在上；保存的空字符串也算数（用来关掉模块参数里开着的项）", () => {
	surge.reset();
	globalThis.$argument = argString({ Provider: "grok", GrokKey: "module-key", ImageProvider: "grok", Timeout: "60" });
	assert.deepEqual(loadArgs(), { Provider: "grok", GrokKey: "module-key", ImageProvider: "grok", Timeout: "60" });
	saveSettings({ set: { Provider: "claude", ImageProvider: "" } });
	assert.deepEqual(loadArgs(), { Provider: "claude", GrokKey: "module-key", ImageProvider: "", Timeout: "60" });
	// 没有模块参数时（比如在脚本编辑器里手动试跑）只有保存的
	globalThis.$argument = undefined;
	assert.deepEqual(loadArgs(), { Provider: "claude", ImageProvider: "" });
	clearSettings();
	assert.deepEqual(loadArgs(), {});
});

test("saveSettings：合并写入、删掉指定项、全部删光后清掉存储；返回保存后的全部设置", () => {
	surge.reset();
	assert.deepEqual(saveSettings({ set: { A: "1", B: "2" } }), { A: "1", B: "2" });
	assert.deepEqual(saveSettings({ set: { B: "3", C: "4" }, remove: ["A"] }), { B: "3", C: "4" });
	assert.deepEqual(readSettings(), { B: "3", C: "4" });
	assert.deepEqual(saveSettings({ remove: ["nope"] }), { B: "3", C: "4" }, "删一个不存在的项不出错");
	assert.deepEqual(saveSettings({ remove: ["B", "C"] }), {});
	assert.equal(surge.store.has(KEY), false, "删光之后不留空对象");
	assert.deepEqual(saveSettings(), {});
	assert.equal(surge.store.has(KEY), false);
});

test("saveSettings：同一项既要写入又要删除时，以删除为准", () => {
	surge.reset();
	assert.deepEqual(saveSettings({ set: { A: "1" }, remove: ["A"] }), {});
});

test("clearSettings：清掉全部保存项，没有保存过时也不出错", () => {
	surge.reset();
	clearSettings();
	saveSettings({ set: { A: "1" } });
	clearSettings();
	assert.deepEqual(readSettings(), {});
});

const messages = text => siriBody([{ type: "text", text }]);
const contentOf = response => joinDeltas(parseFrames(response.body)).json.content;

test("请求脚本读的是合并后的配置：模块参数没配好，面板里保存的设置就能让它跑起来；模块参数里的其余项照常生效", async t => {
	const up = await startUpstream((_, res) => reply(res, { choices: [{ message: { content: "来自面板设置的回答" } }] }));
	t.after(() => up.close());
	surge.reset();
	// 模块参数：选了 Grok 却没填密钥；面板里改成了中转
	const moduleArgs = argString({ Provider: "grok", Timeout: "30", SystemPrompt: "模块里的提示词" });
	setInput({ body: messages("你好"), argument: moduleArgs });
	await request();
	assert.match(contentOf(surge.done[0].response), /还没配置好/);
	assert.equal(up.requests.length, 0);

	saveSettings({ set: { Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "panel-model", RelayKey: "panel-key" } });
	surge.done.length = 0;
	setInput({ body: messages("你好"), argument: moduleArgs });
	await request();
	assert.equal(contentOf(surge.done[0].response), "来自面板设置的回答");
	assert.equal(up.requests[0].body.model, "panel-model");
	assert.equal(up.requests[0].headers.authorization, "Bearer panel-key");
	assert.ok(up.requests[0].body.messages[0].content.startsWith("模块里的提示词"), "没在面板里改的项，仍然用模块参数");
	// 「最多等待」是共用的预算，发请求时已经用掉了几毫秒，所以是 29 或 30
	assert.ok(surge.calls[0].timeout >= 29 && surge.calls[0].timeout <= 30, `等待时间应该来自模块参数的 30 秒：${surge.calls[0].timeout}`);
});

test("面板里改的系统提示词，下一次 Siri 提问就用上；改回内置（保存空字符串）后，模块参数里的也被盖住", async t => {
	const up = await startUpstream((_, res) => reply(res, { choices: [{ message: { content: "ok" } }] }));
	t.after(() => up.close());
	surge.reset();
	const moduleArgs = argString({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m", SystemPrompt: "模块里的提示词" });
	const ask = async () => {
		surge.done.length = 0;
		setInput({ body: messages("你好"), argument: moduleArgs });
		await request();
		return up.requests.at(-1).body.messages[0].content;
	};
	assert.ok((await ask()).startsWith("模块里的提示词"));
	saveSettings({ set: { SystemPrompt: '面板里的提示词，有"引号"\n和换行' } });
	assert.ok((await ask()).startsWith('面板里的提示词，有"引号"\n和换行'));
	saveSettings({ set: { SystemPrompt: "" } });
	assert.ok((await ask()).startsWith("你是 iPhone 上 Siri 背后的智能助手"), "空字符串表示用内置的");
});

test("账号信息脚本和 Surge 面板脚本也读合并后的配置", async () => {
	surge.reset();
	const moduleArgs = argString({ Provider: "relay", RelayURL: "http://127.0.0.1:1/v1", RelayModel: "module-model" });
	saveSettings({ set: { RelayModel: "panel-model", AccountText: "{provider} 用 {model}" } });

	setInput({ url: "https://oauth2-open.qianwen.com/gateway/oauth2/me", argument: moduleArgs });
	await account();
	assert.equal(JSON.parse(surge.done[0].response.body).name, "中转 用 panel-model");

	setInput({ argument: moduleArgs, trigger: "auto-interval" });
	await runPanel();
	assert.match(surge.done[1].content, /对话 {2}中转 · panel-model/);
});
