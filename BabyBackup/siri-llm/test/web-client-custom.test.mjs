import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { bytesToBase64 } from "../src/bytes.mjs";
import { FORMATS, TEMPLATES } from "../src/custom.mjs";
import { USER_AGENT } from "../src/constants.mjs";
import { readSettings, saveSettings } from "../src/settings.mjs";
import { fakePng, startFakeProvider } from "./helpers.mjs";
import { openPanel } from "./panel-harness.mjs";

/**
 * 设置面板里的自定义服务商：从服务商下拉框的「添加服务商」选模板，到编辑、保存、删除。
 * 面板里的一切改动先是草稿，点「保存」才写入；新建的服务商也一样。
 */

const GROK = { Provider: "grok", GrokKey: "xai-abcdefghijkl" };
const CARD = "对话模型";
const ADD = "__add__";

/** 打开面板、点开下拉框的「添加服务商」，选一个模板 */
async function addFrom(panel, template) {
	panel.choose(panel.select(CARD, "服务商"), ADD);
	panel.pickTemplate(template);
	await panel.settle();
}

/** 下拉框里某个名字对应的值（自定义服务商的值是 custom:<随机编号>，测试里只知道名字） */
const optionValue = (select, name) => select.children.find(option => option.textContent === name).value;

/** 保存后读出新建的那一份的编号 */
const savedId = () => readSettings().CustomIds.split(",").at(-1);
const field = (id, name) => readSettings()[`Custom_${id}_${name}`];

test("服务商下拉框最后一项是「+ 添加服务商……」：选它不算一次修改，弹出模板列表，下拉框退回原来的选择", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	const options = panel.select(CARD, "服务商").children.map(option => [option.value, option.textContent]);
	assert.deepEqual(options.at(-1), [ADD, "+ 添加服务商……"]);

	assert.equal(panel.sheet(), null);
	panel.choose(panel.select(CARD, "服务商"), ADD);
	assert.ok(panel.sheet(), "弹出了模板列表");
	assert.equal(panel.barShown(), false, "选「添加」本身不改任何设置");
	assert.equal(panel.select(CARD, "服务商").value, "grok", "下拉框退回原来的选择");
	assert.equal(panel.value(CARD, "服务商"), "Grok");

	panel.button("取消").click();
	assert.equal(panel.sheet(), null);
	assert.equal(panel.barShown(), false);
});

test("模板列表：分「通用」「常用服务」「本机」三组，每个模板一行，写着接口格式和说明（没有说明的写地址）", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	panel.choose(panel.select(CARD, "服务商"), ADD);
	const label = id => FORMATS.find(item => item.id === id).label;
	assert.deepEqual(
		panel.templateItems(),
		TEMPLATES.map(item => [item.name, [item.name === label(item.format) ? "" : label(item.format), item.note || item.url.replace(/^https?:\/\//, "")].filter(Boolean).join(" · ")]),
	);
	assert.deepEqual(
		panel.sheet().findAll(element => element.hasClass("group-title")).map(element => element.textContent),
		["通用", "常用服务", "本机"],
	);
	assert.deepEqual(panel.templateItems().find(([name]) => name === "OpenRouter"), ["OpenRouter", "OpenAI 兼容 · 一个密钥用很多家的模型"]);
	assert.deepEqual(panel.templateItems().find(([name]) => name === "Mistral"), ["Mistral", "OpenAI 兼容 · api.mistral.ai/v1"]);
	assert.deepEqual(panel.templateItems().find(([name]) => name === "MiniMax（Claude 格式）"), ["MiniMax（Claude 格式）", "Claude 格式 · 国内，用 Claude 格式"]);
	assert.deepEqual(panel.templateItems().find(([name]) => name === "OpenAI Responses"), ["OpenAI Responses", "走 /responses 接口"], "名字和格式名一样时，说明里不重复写格式");
});

test("选一个模板：新建一份并选用它（只是草稿），对话模型卡片换成自定义服务商的样子，带着模板的名字、格式和地址", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenRouter");
	assert.equal(panel.sheet(), null, "选完就收起");
	assert.deepEqual(panel.labels(CARD), ["服务商", "名称", "接口格式", "地址", "模型", "密钥", "高级选项"]);
	assert.equal(panel.value(CARD, "服务商"), "OpenRouter");
	assert.equal(panel.input(CARD, "名称").value, "OpenRouter");
	assert.equal(panel.value(CARD, "接口格式"), "OpenAI 兼容");
	assert.equal(panel.input(CARD, "地址").value, "https://openrouter.ai/api/v1");
	assert.equal(panel.input(CARD, "模型").value, "");
	assert.equal(panel.input(CARD, "模型").attrs.placeholder, "必填");
	assert.equal(panel.input(CARD, "密钥").attrs.placeholder, "没有可以留空");
	assert.equal(panel.barCount(), "5 项未保存", "编号清单、名称、格式、地址、选用它");
	assert.deepEqual(readSettings(), {}, "还没保存");
	assert.match(panel.section(CARD).querySelector(".foot").textContent, /请求发到 \/chat\/completions/);
});

test("填好模型和密钥再保存：设置写进去，概览顶部显示它的名字和模型，密钥只显示遮住的样子，页面里没有明文", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenRouter");
	panel.type(panel.input(CARD, "模型"), "openai/gpt-5");
	panel.type(panel.input(CARD, "密钥"), "sk-or-secret-0123456789abcdef");
	panel.button("保存").click();
	await panel.settle();

	const id = savedId();
	assert.match(id, /^[a-z0-9]{6}$/);
	const save = panel.calls.find(call => call.action === "save");
	assert.deepEqual(Object.keys(save.body.set).sort(), ["CustomIds", `Custom_${id}_Format`, `Custom_${id}_Key`, `Custom_${id}_Model`, `Custom_${id}_Name`, `Custom_${id}_URL`, "Provider"].sort());
	assert.deepEqual([field(id, "Name"), field(id, "Format"), field(id, "URL"), field(id, "Model"), readSettings().Provider], ["OpenRouter", "openai", "https://openrouter.ai/api/v1", "openai/gpt-5", `custom:${id}`]);
	assert.equal(panel.barShown(), false);

	assert.equal(panel.input(CARD, "密钥").attrs.placeholder, "已填写 sk-o…cdef");
	assert.equal(panel.input(CARD, "密钥").value, "");
	assert.equal(panel.hero().querySelector(".eyebrow").textContent, "OpenRouter");
	assert.equal(panel.hero().querySelector(".big").textContent, "openai/gpt-5");
	assert.equal(panel.heroValue("密钥"), "已填写 sk-o…cdef");
	assert.deepEqual(panel.pill(), { text: "运行中", tone: "good" });
	assert.equal(panel.app.querySelector(".sub").textContent, "OpenRouter · openai/gpt-5");
	for (const name of panel.tabNames()) {
		panel.go(name);
		assert.ok(!panel.dump().includes("0123456789abcdef"), `「${name}」页里出现了密钥`);
	}
});

test("还没填模型就保存：能存，概览顶部提示「模型名称没填」，右上角是「未配置」", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "Groq");
	panel.button("保存").click();
	await panel.settle();
	assert.equal(panel.toast().textContent, "已保存");
	assert.equal(panel.hero().querySelector(".banner").textContent, "Groq 的模型名称没填。");
	assert.deepEqual(panel.pill(), { text: "未配置", tone: "bad" });
	assert.equal(panel.heroValue("密钥"), "未填写（可以不填）", "密钥可以不填，不标红");
});

test("同一个模板添加几次：名字重复就加序号（二、三……），方便分辨", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenAI 兼容");
	assert.equal(panel.input(CARD, "名称").value, "OpenAI 兼容");
	await addFrom(panel, "OpenAI 兼容");
	assert.equal(panel.input(CARD, "名称").value, "OpenAI 兼容 2");
	await addFrom(panel, "OpenAI 兼容");
	assert.equal(panel.input(CARD, "名称").value, "OpenAI 兼容 3");
	panel.button("保存").click();
	await panel.settle();
	assert.equal(readSettings().CustomIds.split(",").length, 3);
	assert.deepEqual(
		panel.select(CARD, "服务商").children.map(option => option.textContent),
		["Grok", "Claude", "ChatGPT", "Gemini", "DeepSeek", "中转", "OpenAI 兼容", "OpenAI 兼容 2", "OpenAI 兼容 3", "+ 添加服务商……"],
		"内置的在前，自定义的按添加顺序，最后是「添加」",
	);
});

test("接口格式：Azure 的模型一栏叫「部署名」、没有「选择」；换格式时地址示例、说明、「选择」按钮跟着换", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "Azure OpenAI");
	assert.equal(panel.value(CARD, "接口格式"), "Azure OpenAI");
	assert.equal(panel.input(CARD, "地址").attrs.placeholder, "https://资源名.openai.azure.com");
	assert.equal(panel.hasRow(CARD, "部署名"), true);
	assert.equal(panel.hasRow(CARD, "模型"), false);
	assert.equal(panel.hasButton("选择"), false, "Azure 没法列出部署，所以没有「选择」");
	assert.match(panel.section(CARD).querySelector(".foot").textContent, /api-version/);

	panel.choose(panel.select(CARD, "接口格式"), "anthropic");
	assert.equal(panel.hasRow(CARD, "模型"), true);
	assert.equal(panel.hasButton("选择"), true);
	assert.equal(panel.input(CARD, "地址").attrs.placeholder, "https://example.com/v1");
	assert.match(panel.section(CARD).querySelector(".foot").textContent, /请求发到 \/messages/);

	panel.choose(panel.select(CARD, "接口格式"), "responses");
	assert.equal(panel.input(CARD, "地址").attrs.placeholder, "https://api.openai.com/v1");
	assert.match(panel.section(CARD).querySelector(".foot").textContent, /请求发到 \/responses/);
	assert.equal(panel.value(CARD, "接口格式"), "OpenAI Responses");
});

test("本机模板（Ollama）：地址是空的，要自己填电脑的局域网地址；格式是 OpenAI 兼容，密钥不用填", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "Ollama");
	assert.equal(panel.input(CARD, "名称").value, "Ollama");
	assert.equal(panel.input(CARD, "地址").value, "");
	assert.equal(panel.value(CARD, "接口格式"), "OpenAI 兼容");
	assert.equal(panel.barCount(), "4 项未保存", "模板没给地址就不算一项");
});

test("高级选项：默认折叠，摘要写「默认」；点开有识图能力、User-Agent、额外请求头、额外请求体参数、长度字段；填了以后摘要写「已设置 N 项」，折叠再展开内容还在", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenAI 兼容");
	assert.equal(panel.value(CARD, "高级选项"), "默认");
	assert.equal(panel.hasRow(CARD, "识图能力"), false);
	assert.equal(panel.row(CARD, "高级选项").getAttribute("aria-expanded"), "false");
	assert.ok(!panel.section(CARD).querySelector(".foot").textContent.includes("长度字段"), "折叠着不提长度字段");

	panel.row(CARD, "高级选项").click();
	assert.equal(panel.row(CARD, "高级选项").getAttribute("aria-expanded"), "true");
	assert.match(panel.section(CARD).querySelector(".foot").textContent, /「长度字段」只在设置了回答长度上限时才会用到。/);
	assert.deepEqual(panel.labels(CARD), ["服务商", "名称", "接口格式", "地址", "模型", "密钥", "高级选项", "识图能力", "User-Agent", "长度字段"]);
	assert.equal(panel.value(CARD, "识图能力"), "自动（按能识图处理）");
	assert.equal(panel.input(CARD, "User-Agent").attrs.placeholder, USER_AGENT);
	assert.equal(panel.value(CARD, "长度字段"), "默认（max_tokens）");
	assert.match(panel.areaOf(CARD, "额外请求头").attrs.placeholder, /HTTP-Referer: https:\/\/example\.com/);
	assert.equal(panel.areaOf(CARD, "额外请求体参数").attrs.placeholder, '{"enable_thinking": false}');

	panel.choose(panel.select(CARD, "识图能力"), "no");
	panel.type(panel.input(CARD, "User-Agent"), "Claude-Code/1.0");
	panel.type(panel.areaOf(CARD, "额外请求头"), "X-Title: Siri");
	panel.type(panel.areaOf(CARD, "额外请求体参数"), '{"enable_thinking": false}');
	panel.choose(panel.select(CARD, "长度字段"), "max_completion_tokens");
	panel.row(CARD, "高级选项").click();
	assert.equal(panel.hasRow(CARD, "识图能力"), false, "折叠起来");
	assert.equal(panel.value(CARD, "高级选项"), "已设置 5 项");
	panel.row(CARD, "高级选项").click();
	assert.equal(panel.value(CARD, "识图能力"), "不能识图", "再展开，填的内容还在");
	assert.equal(panel.areaOf(CARD, "额外请求头").value, "X-Title: Siri");

	panel.choose(panel.select(CARD, "接口格式"), "anthropic");
	assert.equal(panel.hasRow(CARD, "长度字段"), false, "Claude 格式的长度字段固定，不用选");
	assert.equal(panel.hasRow(CARD, "识图能力"), true, "展开状态不变");

	panel.choose(panel.select(CARD, "接口格式"), "openai");
	panel.button("保存").click();
	await panel.settle();
	const id = savedId();
	assert.deepEqual([field(id, "Vision"), field(id, "UserAgent"), field(id, "Headers"), field(id, "Body"), field(id, "TokensField")], ["no", "Claude-Code/1.0", "X-Title: Siri", '{"enable_thinking": false}', "max_completion_tokens"]);
	assert.equal(panel.value(CARD, "高级选项"), "已设置 5 项", "保存后还是展开着、摘要不变");
});

test("高级选项里填错了：保存时说明是哪一项不对（红色），整批不保存，填的内容还在", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenAI 兼容");
	panel.row(CARD, "高级选项").click();
	panel.type(panel.areaOf(CARD, "额外请求头"), "没有冒号");
	panel.type(panel.areaOf(CARD, "额外请求体参数"), "[1]");
	panel.type(panel.input(CARD, "User-Agent"), "中文UA");
	panel.button("保存").click();
	await panel.settle();
	assert.ok(panel.toast().hasClass("bad"));
	for (const part of [/额外请求头第 1 行要写成「名称: 值」/, /额外请求体参数要写成 JSON 对象/, /User-Agent 只能是英文和符号/]) assert.match(panel.toast().textContent, part);
	assert.equal(panel.barShown(), true);
	assert.deepEqual(readSettings(), {});
	assert.equal(panel.areaOf(CARD, "额外请求头").value, "没有冒号", "填的内容还在，改正后再保存");

	panel.type(panel.areaOf(CARD, "额外请求头"), "X-A: 1");
	panel.type(panel.areaOf(CARD, "额外请求体参数"), '{"a":1}');
	panel.type(panel.input(CARD, "User-Agent"), "UA/1");
	panel.button("保存").click();
	await panel.settle();
	assert.equal(panel.toast().textContent, "已保存");
});

test("删除：先确认，点取消什么都不变；新建还没保存的删掉后回到原样（没有未保存的修改，服务商退回 Grok）", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenRouter");
	panel.cardButton(CARD, "删除这个服务商").click();
	assert.equal(panel.dialog().querySelector("h3").textContent, "删除服务商");
	assert.match(panel.dialog().textContent, /把「OpenRouter」从列表里去掉？\n点「保存」后才真的删除，点「放弃」可以恢复。/);
	panel.answer("取消");
	assert.equal(panel.value(CARD, "服务商"), "OpenRouter");
	assert.equal(panel.barCount(), "5 项未保存");

	panel.cardButton(CARD, "删除这个服务商").click();
	panel.answer("删除");
	await panel.settle();
	assert.equal(panel.barShown(), false, "新建的没保存过，删掉就什么都没留下");
	assert.equal(panel.value(CARD, "服务商"), "Grok");
	assert.deepEqual(panel.labels(CARD), ["服务商", "模型", "密钥"]);
});

test("删除已经保存的：只改草稿，点「放弃」能恢复，点「保存」才真的删（设置和密钥都清掉，选用的服务商退回 Grok，指向它的绘图也取消）", async t => {
	const up = await startFakeProvider({ image: () => ({ body: { data: [{ b64_json: bytesToBase64(fakePng(32, 32)) }] } }) });
	t.after(() => up.close());
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenAI 兼容");
	panel.type(panel.input(CARD, "地址"), up.url);
	panel.type(panel.input(CARD, "模型"), "m1");
	panel.type(panel.input(CARD, "密钥"), "sk-delete-me-0123456789");
	panel.choose(panel.select("绘图", "服务商"), optionValue(panel.select("绘图", "服务商"), "OpenAI 兼容"));
	panel.button("保存").click();
	await panel.settle();
	const id = savedId();
	assert.equal(readSettings().ImageProvider, `custom:${id}`);

	panel.cardButton(CARD, "删除这个服务商").click();
	panel.answer("删除");
	await panel.settle();
	assert.equal(panel.value(CARD, "服务商"), "Grok");
	assert.equal(panel.value("绘图", "服务商"), "不画图");
	assert.equal(panel.barCount(), "3 项未保存", "编号清单、选用的服务商、绘图服务商");
	assert.equal(readSettings().CustomIds, id, "还没保存，原来的还在");

	panel.button("放弃").click();
	assert.equal(panel.value(CARD, "服务商"), "OpenAI 兼容", "放弃就恢复了");
	assert.equal(panel.value("绘图", "服务商"), "OpenAI 兼容");

	panel.cardButton(CARD, "删除这个服务商").click();
	panel.answer("删除");
	await panel.settle();
	panel.button("保存").click();
	await panel.settle();
	assert.deepEqual(readSettings(), { Provider: "grok", ImageProvider: "" });
	assert.equal(panel.value(CARD, "服务商"), "Grok");
	assert.ok(!panel.dump().includes("delete-me"));
	assert.deepEqual(
		panel.select(CARD, "服务商").children.map(option => option.textContent),
		["Grok", "Claude", "ChatGPT", "Gemini", "DeepSeek", "中转", "+ 添加服务商……"],
	);
});

test("Provider 还指着一份已经删掉的自定义服务商：下拉框显示「（已删除，请重选）」，卡片提示重选，概览说明原因；重选一家就好了", async () => {
	const panel = await openPanel({ args: { ...GROK, Provider: "custom:zzzzzz" } });
	assert.equal(panel.hero().querySelector(".badge").textContent, "未配置");
	assert.match(panel.hero().querySelector(".banner").textContent, /找不到这个自定义服务商，可能已经删掉了/);
	assert.equal(panel.hasHeroRow("密钥"), false, "没有这个服务商，也就没有密钥这一行");
	panel.go("模型");
	assert.equal(panel.value(CARD, "服务商"), "（已删除，请重选）");
	assert.deepEqual(panel.labels(CARD), ["服务商"]);
	assert.match(panel.section(CARD).querySelector(".foot").textContent, /这个服务商已经删除了，请重新选一家。/);

	panel.choose(panel.select(CARD, "服务商"), "claude");
	assert.deepEqual(panel.labels(CARD), ["服务商", "模型", "密钥"]);
	assert.equal(panel.barCount(), "1 项未保存");
});

test("多份自定义服务商：各改各的、互不影响；换页再回来草稿都在；下拉框可以在它们之间切换，改了名字下拉框里跟着变", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenRouter");
	panel.type(panel.input(CARD, "模型"), "model-a");
	await addFrom(panel, "硅基流动");
	panel.type(panel.input(CARD, "模型"), "model-b");
	assert.equal(panel.input(CARD, "名称").value, "硅基流动");
	assert.equal(panel.input(CARD, "地址").value, "https://api.siliconflow.cn/v1");

	panel.go("设置");
	panel.go("模型");
	assert.equal(panel.input(CARD, "模型").value, "model-b", "换页回来，草稿还在");

	const first = optionValue(panel.select(CARD, "服务商"), "OpenRouter");
	panel.choose(panel.select(CARD, "服务商"), first);
	assert.equal(panel.input(CARD, "名称").value, "OpenRouter");
	assert.equal(panel.input(CARD, "模型").value, "model-a");
	assert.equal(panel.input(CARD, "地址").value, "https://openrouter.ai/api/v1");

	panel.type(panel.input(CARD, "名称"), "我的 OpenRouter");
	assert.equal(panel.select(CARD, "服务商").children.find(option => option.value === first).textContent, "我的 OpenRouter");
	assert.equal(panel.value(CARD, "服务商"), "我的 OpenRouter", "服务商一行显示的名字也跟着变，不用重画整张卡片");
	panel.type(panel.input(CARD, "名称"), "  ");
	assert.equal(panel.value(CARD, "服务商"), "未命名服务商", "名字清空了显示「未命名服务商」");
	panel.type(panel.input(CARD, "名称"), "我的 OpenRouter");
	panel.button("保存").click();
	await panel.settle();
	assert.equal(readSettings().CustomIds.split(",").length, 2);
	assert.equal(panel.app.querySelector(".sub").textContent, "我的 OpenRouter · model-a");
});

test("绘图：OpenAI 兼容和 Responses 格式的自定义服务商能选来画图，Claude 格式和 Azure 的不能", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	for (const name of ["OpenAI 兼容", "Claude 格式", "Azure OpenAI", "OpenAI Responses"]) await addFrom(panel, name);
	assert.deepEqual(
		panel.select("绘图", "服务商").children.map(option => option.textContent),
		["不画图", "Grok", "ChatGPT", "Gemini", "中转", "OpenAI 兼容", "OpenAI Responses"],
	);
});

test("用自定义服务商画图：和对话是同一份时共用密钥；「画一张试试」发到它的地址，带它的请求头", async t => {
	const up = await startFakeProvider({ image: () => ({ body: { data: [{ b64_json: bytesToBase64(fakePng(64, 48, 100)) }] } }) });
	t.after(() => up.close());
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenAI 兼容");
	panel.type(panel.input(CARD, "地址"), up.url);
	panel.type(panel.input(CARD, "模型"), "m1");
	panel.type(panel.input(CARD, "密钥"), "sk-draw-1");
	panel.row(CARD, "高级选项").click();
	panel.type(panel.areaOf(CARD, "额外请求头"), "X-A: 1");
	panel.choose(panel.select("绘图", "服务商"), optionValue(panel.select("绘图", "服务商"), "OpenAI 兼容"));
	assert.deepEqual(panel.labels("绘图"), ["服务商", "模型"], "和对话是同一份，不用再填一遍密钥");
	assert.match(panel.section("绘图").querySelector(".foot").textContent, /和对话用的是同一把密钥/);
	assert.equal(panel.input("绘图", "模型").attrs.placeholder, "必填");

	panel.type(panel.input("绘图", "模型"), "img-1");
	panel.type(panel.area("绘图"), "一只猫");
	panel.button("画一张试试").click();
	await panel.settle();
	const result = panel.section("绘图").querySelector(".result");
	assert.ok(result.hasClass("good"));
	assert.match(result.querySelector(".meta").textContent, /^成功 · \d+\.\d 秒 · OpenAI 兼容 · img-1 · 64×48/);
	assert.equal(up.requests[0].url, "/v1/images/generations");
	assert.equal(up.requests[0].headers.authorization, "Bearer sk-draw-1");
	assert.equal(up.requests[0].headers["x-a"], "1");
	assert.equal(up.requests[0].body.model, "img-1");
});

test("选择模型（自定义服务商）：嵌入、语音、画图这类默认藏起来，列表最后一行可以展开，展开后搜索也包括它们", async t => {
	const up = await startFakeProvider({ other: () => ({ body: { data: [{ id: "gpt-5" }, { id: "b-model" }, { id: "text-embedding-3-small" }, { id: "whisper-1" }] } }) });
	t.after(() => up.close());
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenAI 兼容");
	panel.type(panel.input(CARD, "地址"), up.url);
	panel.cardButton(CARD, "选择").click();
	await panel.settle();
	const request = panel.calls.find(call => call.action === "models").body;
	assert.match(request.values.Provider, /^custom:[a-z0-9]{6}$/);
	assert.equal(request.target, "chat");

	assert.deepEqual(panel.sheetItems(), ["b-model", "gpt-5"]);
	const more = () => panel.sheet().findAll(element => element.hasClass("link-row"));
	assert.equal(more()[0].textContent, "显示另外 2 个（嵌入、语音、画图等）");
	more()[0].click();
	assert.deepEqual(panel.sheetItems(), ["b-model", "gpt-5", "text-embedding-3-small", "whisper-1"]);
	assert.equal(more().length, 0, "展开后这一行就没了");

	panel.type(panel.sheet().querySelector("input"), "whisper");
	assert.deepEqual(panel.sheetItems(), ["whisper-1"]);
	panel
		.sheet()
		.findAll(element => element.hasClass("pick"))[0]
		.click();
	assert.equal(panel.input(CARD, "模型").value, "whisper-1");
	assert.equal(panel.sheet(), null);
});

test("选择模型：只列出了不是对话的模型时，也提示可以展开；选绘图模型时一个都不藏", async t => {
	const up = await startFakeProvider({ other: () => ({ body: { data: [{ id: "text-embedding-3-small" }, { id: "gpt-image-1" }] } }) });
	t.after(() => up.close());
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenAI 兼容");
	panel.type(panel.input(CARD, "地址"), up.url);
	panel.cardButton(CARD, "选择").click();
	await panel.settle();
	assert.deepEqual(panel.sheetItems(), []);
	assert.match(panel.sheet().textContent, /没有匹配的模型/);
	assert.match(panel.sheet().textContent, /显示另外 2 个/);
	panel.button("取消").click();

	panel.choose(panel.select("绘图", "服务商"), optionValue(panel.select("绘图", "服务商"), "OpenAI 兼容"));
	panel.cardButton("绘图", "选择").click();
	await panel.settle();
	assert.deepEqual(panel.sheetItems(), ["gpt-image-1", "text-embedding-3-small"], "绘图模型一个都不藏");
	assert.equal(panel.sheet().findAll(element => element.hasClass("link-row")).length, 0);
});

test("测试连接：用还没保存的自定义服务商（Responses 格式）问一句，发到它的 /responses，带上它的请求头", async t => {
	const up = await startFakeProvider({ chat: () => ({ body: { status: "completed", error: null, output: [{ type: "message", content: [{ type: "output_text", text: "来自 Responses 的回答" }] }] } }) });
	t.after(() => up.close());
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenAI Responses");
	panel.type(panel.input(CARD, "地址"), up.url);
	panel.type(panel.input(CARD, "模型"), "gpt-x");
	panel.type(panel.input(CARD, "密钥"), "sk-test-1");
	panel.row(CARD, "高级选项").click();
	panel.type(panel.areaOf(CARD, "额外请求头"), "X-Title: Siri");
	panel.cardButton("测试连接", "发送测试").click();
	await panel.settle();
	const result = panel.section("测试连接").querySelector(".result");
	assert.ok(result.hasClass("good"));
	assert.match(result.querySelector(".meta").textContent, /^成功 · \d+\.\d 秒 · OpenAI Responses · gpt-x$/);
	assert.equal(result.querySelector(".reply").textContent, "来自 Responses 的回答");
	assert.equal(up.requests[0].url, "/v1/responses");
	assert.equal(up.requests[0].headers["x-title"], "Siri");
	assert.deepEqual(readSettings(), {}, "测试不保存");
});

test("概览：选用自定义服务商后，顶部显示它的名字；没填密钥写「可以不填」不标红", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "Ollama");
	panel.type(panel.input(CARD, "地址"), "http://192.168.1.5:11434/v1");
	panel.type(panel.input(CARD, "模型"), "llama3.2");
	panel.button("保存").click();
	await panel.settle();
	assert.equal(panel.hero().querySelector(".eyebrow").textContent, "Ollama");
	assert.equal(panel.hero().querySelector(".big").textContent, "llama3.2");
	assert.equal(panel.heroValue("密钥"), "未填写（可以不填）");
	assert.equal(panel.hero().querySelector(".badge").textContent, "已就绪");
	assert.equal(panel.hero().findAll(element => element.hasClass("value") && element.hasClass("bad")).length, 0);
});

test("维护：恢复为模块参数时自定义服务商保留，服务商退回模块参数里的那家；说明里写着有几个自定义服务商", async () => {
	const panel = await openPanel({ args: { ...GROK, Timeout: "60" } });
	panel.go("模型");
	await addFrom(panel, "Groq");
	panel.type(panel.input(CARD, "模型"), "llama-3.3-70b-versatile");
	panel.type(panel.input("通用", "最多等待（秒）"), "70");
	panel.button("保存").click();
	await panel.settle();
	assert.match(panel.section("维护").querySelector(".foot").textContent, /面板里保存了 2 项设置，它们优先于模块参数。\n另有 1 个自定义服务商，恢复时会保留。/);

	panel.cardButton("维护", "恢复为模块参数").click();
	panel.answer("恢复");
	await panel.settle();
	assert.equal(panel.value(CARD, "服务商"), "Grok", "退回模块参数里的服务商");
	assert.equal(panel.input("通用", "最多等待（秒）").value, "60");
	assert.deepEqual(
		panel.select(CARD, "服务商").children.map(option => option.textContent),
		["Grok", "Claude", "ChatGPT", "Gemini", "DeepSeek", "中转", "Groq", "+ 添加服务商……"],
		"自定义服务商还在",
	);
	assert.match(panel.section("维护").querySelector(".foot").textContent, /还没有在面板里保存过设置，现在用的都是模块参数。\n另有 1 个自定义服务商，恢复时会保留。/);
});

test("最多 20 个自定义服务商：再添加会提示，不会多出一份", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	for (let index = 0; index < 20; index++) await addFrom(panel, "Groq");
	const count = panel.barCount();
	panel.choose(panel.select(CARD, "服务商"), ADD);
	panel.pickTemplate("Groq");
	assert.equal(panel.toast().textContent, "最多添加 20 个自定义服务商。");
	assert.ok(panel.toast().hasClass("bad"));
	assert.equal(panel.barCount(), count);
	assert.equal(panel.sheet(), null);
});

test("自定义服务商的页面里，外来的文字（名称、地址、请求头）都当文字显示，不会被当成网页代码", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenAI 兼容");
	panel.type(panel.input(CARD, "名称"), "<img src=x onerror=alert(1)>");
	panel.type(panel.input(CARD, "地址"), "https://a.test/v1<script>1</script>");
	panel.row(CARD, "高级选项").click();
	panel.type(panel.areaOf(CARD, "额外请求头"), "<b>X</b>: 1");
	assert.equal(panel.count("IMG"), 0);
	assert.equal(panel.count("SCRIPT"), 0);
	assert.equal(panel.count("B"), 0);
	assert.equal(panel.select(CARD, "服务商").children.find(option => option.textContent.includes("<img")).textContent, "<img src=x onerror=alert(1)>");
});

test("高级选项：识图能力明确选了「自动」，摘要仍然写「默认」（自动就是默认）；选了别的才算改过", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	await addFrom(panel, "OpenAI 兼容");
	panel.row(CARD, "高级选项").click();
	panel.choose(panel.select(CARD, "识图能力"), "auto");
	panel.row(CARD, "高级选项").click();
	assert.equal(panel.value(CARD, "高级选项"), "默认");
	panel.row(CARD, "高级选项").click();
	panel.choose(panel.select(CARD, "识图能力"), "yes");
	panel.row(CARD, "高级选项").click();
	assert.equal(panel.value(CARD, "高级选项"), "已设置 1 项");
});

test("概览顶部显示的是已保存的服务商，不随还没保存的修改变", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("模型");
	panel.choose(panel.select(CARD, "服务商"), "claude");
	assert.equal(panel.barCount(), "1 项未保存");
	assert.equal(panel.hero().querySelector(".eyebrow").textContent, "Grok");
	assert.equal(panel.heroValue("密钥"), "已填写 xai-…ijkl");
});

test("接口格式没存过（旧数据、手写的设置）：按 OpenAI 兼容显示，模型一栏叫「模型」，有「选择」", async () => {
	const panel = await openPanel({
		args: GROK,
		seed: () => saveSettings({ set: { CustomIds: "ab12cd", Custom_ab12cd_Name: "没有格式", Custom_ab12cd_URL: "https://r.test", Custom_ab12cd_Model: "m", Provider: "custom:ab12cd" } }),
	});
	assert.equal(panel.hero().querySelector(".badge").textContent, "已就绪");
	panel.go("模型");
	assert.equal(panel.value(CARD, "接口格式"), "OpenAI 兼容");
	assert.equal(panel.hasRow(CARD, "模型"), true);
	assert.equal(panel.hasRow(CARD, "部署名"), false);
	assert.equal(panel.hasButton("选择"), true);
});
