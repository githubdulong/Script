import assert from "node:assert/strict";
import { test } from "node:test";
import { SIRI_MODEL_ID, SIRI_VISION_MODEL_ID, buildSiriBody } from "../src/siri.mjs";
import { DEFAULT_VISION_PROMPT, noVisionText, visionSummary } from "../src/vision.mjs";
import { joinDeltas, parseFrames } from "./helpers.mjs";

test("内置视觉智能提示词：先说图里是什么、读出文字并翻译、简洁不套话不用 emoji、看不清如实说", () => {
	assert.match(DEFAULT_VISION_PROMPT, /先说明图里主要是什么/);
	assert.match(DEFAULT_VISION_PROMPT, /图里有文字就读出来/);
	assert.match(DEFAULT_VISION_PROMPT, /中文翻译/);
	assert.match(DEFAULT_VISION_PROMPT, /接着提问/);
	assert.match(DEFAULT_VISION_PROMPT, /不要寒暄/);
	assert.match(DEFAULT_VISION_PROMPT, /不要使用 emoji/);
	assert.match(DEFAULT_VISION_PROMPT, /不要编造/);
	assert.ok(DEFAULT_VISION_PROMPT.split("\n").every(line => line === line.trim() && line !== ""));
});

test("noVisionText：说明当前模型不能识图、给出两条出路（换模型 / 关掉视觉智能）", () => {
	const text = noVisionText({ label: "DeepSeek", model: "deepseek-v4-pro" });
	assert.deepEqual(text.split("\n"), [
		"当前的模型不能识图",
		"服务商：DeepSeek · deepseek-v4-pro",
		"视觉智能需要能识图的模型，Grok、Claude、ChatGPT、Gemini 和 DeepSeek 的 deepseek-flash 都可以。",
		"也可以在设置面板的「接管」里关掉「视觉智能」，让它交给千问。",
	]);
});

test("visionSummary：取回答的第一句话，去掉 Markdown 符号，最多 20 个字", () => {
	assert.equal(visionSummary("这是一包**利群（新版）**香烟，属于中国烟草行业的老字号。"), "这是一包利群（新版）香烟，属于中国烟草行");
	assert.equal(visionSummary("这是一只猫。它在晒太阳。"), "这是一只猫");
	assert.equal(visionSummary("看起来是一张路牌！上面写着：前方施工"), "看起来是一张路牌");
	assert.equal(visionSummary("What is this? A cat."), "What is this");
	assert.equal(visionSummary("# 标题行\n\n正文第一句。"), "标题行");
	assert.equal(visionSummary("\n\n  \n> 引用的一句话；后面的不要"), "引用的一句话");
	assert.equal(visionSummary("- 一只猫"), "一只猫", "列表的短横");
	assert.equal(visionSummary("---\n这是一只猫。"), "这是一只猫", "分割线整行去掉，取下一行");
	assert.equal(visionSummary("_斜体_的一句话"), "斜体的一句话");
	assert.equal(visionSummary("~~删除线~~的一句话"), "删除线的一句话");
	assert.equal(visionSummary("`代码`的一句话"), "代码的一句话");
	assert.equal(visionSummary("**"), "视觉智能", "去掉符号后什么都不剩，用默认标题");
	assert.equal(visionSummary(""), "视觉智能");
	assert.equal(visionSummary("字".repeat(50)), "字".repeat(20));
	assert.equal(Array.from(visionSummary("😀".repeat(30))).length, 20, "按字符数，不会把 emoji 切成两半");
});

test("响应结束时的 model：视觉智能是 qwenapp-apple-vqa-siri，开头那条仍是 qwenapp-apple-tqa（和真实响应一样）；默认不变", () => {
	const frames = parseFrames(buildSiriBody({ text: "这是一只猫", continueUrl: "https://x.test", summary: "猫", model: SIRI_VISION_MODEL_ID }));
	assert.equal(SIRI_VISION_MODEL_ID, "qwenapp-apple-vqa-siri");
	assert.equal(frames.find(f => f.event === "session.response.created").data["session.response.created"].model, SIRI_MODEL_ID);
	assert.equal(frames.at(-1).data["session.response.done"].model, SIRI_VISION_MODEL_ID);
	assert.deepEqual(joinDeltas(frames).json, { content: "这是一只猫", suggestions: ["", "", ""], summary: "猫" }, "JSON 的格式和 Siri 对话一样");

	const plain = parseFrames(buildSiriBody({ text: "你好", continueUrl: "https://x.test", summary: "标题" }));
	assert.equal(plain.at(-1).data["session.response.done"].model, SIRI_MODEL_ID);
});
