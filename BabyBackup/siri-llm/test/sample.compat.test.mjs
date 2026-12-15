import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SIRI_VISION_MODEL_ID, buildComposeBody, buildSiriBody, buildSiriImageBody } from "../src/siri.mjs";
import { joinDeltas, parseFrames } from "./helpers.mjs";

/**
 * 对照真实抓包：设置环境变量指向抓到的 SSE 响应文件即可运行，未设置则跳过。
 *   SIRI_SAMPLE        普通文字回答的响应
 *   SIRI_IMAGE_SAMPLE  画图回答的响应
 *   SIRI_COMPOSE_SAMPLE  写作工具「撰写」的响应
 *   SIRI_VISION_HAR    视觉智能（相机识图）的抓包（Surge 导出的 HAR 文件）
 * 比较「事件顺序 + 每个事件载荷的键结构」，不比较具体的 id / 时间 / 文本。
 */
const DELTA = "session.response.choices[].items[].message.content[].text.value.delta";
const shape = v => (Array.isArray(v) ? (v.length ? [shape(v[0])] : []) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, shape(v[k])])) : typeof v);
/** 连续的 delta 折叠成一个，因为数量取决于模型输出 */
const outline = frames => frames.reduce((acc, f) => (f.event === DELTA && acc.at(-1)?.event === DELTA ? acc : [...acc, { event: f.event, shape: shape(f.data) }]), []);
const read = path => parseFrames(readFileSync(path, "utf8"));

test("文字回答：事件顺序与载荷结构和真实样本一致", { skip: !process.env.SIRI_SAMPLE && "未设置 SIRI_SAMPLE" }, () => {
	const real = read(process.env.SIRI_SAMPLE);
	const ours = parseFrames(buildSiriBody({ text: `你好\n${"世界".repeat(40)}`, continueUrl: "https://relay.test", summary: "标题" }));
	assert.deepEqual(outline(ours), outline(real));

	const realJoined = joinDeltas(real);
	const oursJoined = joinDeltas(ours);
	assert.deepEqual(Object.keys(oursJoined.json), Object.keys(realJoined.json));
	const tail = /", "suggestions":\["", "", ""\], "summary": ".*"\}$/;
	assert.match(realJoined.raw, tail);
	assert.match(oursJoined.raw, tail);
});

test("画图回答：事件顺序与载荷结构和真实样本一致（含图片地址、尺寸、说明文字的 JSON）", { skip: !process.env.SIRI_IMAGE_SAMPLE && "未设置 SIRI_IMAGE_SAMPLE" }, () => {
	const real = read(process.env.SIRI_IMAGE_SAMPLE);
	const ours = parseFrames(
		buildSiriImageBody({
			url: "https://yabuli-sh-prod.oss-cn-shanghai.aliyuncs.com/yabuli/image-generation/prod/final/siri-llm/0123456789abcdef0123456789abcdef.png",
			width: 1024,
			height: 1024,
			prompt: "a baby penguin",
			caption: "一只小企鹅",
			summary: "生成小企鹅",
			continueUrl: "https://relay.test",
		}),
	);
	assert.deepEqual(outline(ours), outline(real));
	assert.deepEqual(Object.keys(joinDeltas(ours).json), Object.keys(joinDeltas(real).json));
	assert.equal(ours.at(-1).data["session.response.done"].model, real.at(-1).data["session.response.done"].model);
});

test("创作回答：事件顺序与载荷结构和真实样本一致，JSON 正好是 body 和三条 refinements，格式也一样", { skip: !process.env.SIRI_COMPOSE_SAMPLE && "未设置 SIRI_COMPOSE_SAMPLE" }, () => {
	const real = read(process.env.SIRI_COMPOSE_SAMPLE);
	const ours = parseFrames(buildComposeBody({ text: `你好\n${"世界".repeat(40)}`, refinements: ["改成更简短的版本", "换成更正式的语气", "改成要点列表"], continueUrl: "https://relay.test" }));
	assert.deepEqual(outline(ours), outline(real));

	const realJoined = joinDeltas(real);
	const oursJoined = joinDeltas(ours);
	assert.deepEqual(Object.keys(oursJoined.json), Object.keys(realJoined.json));
	assert.equal(oursJoined.json.refinements.length, realJoined.json.refinements.length);
	// 连逗号后面的空格都和真实的一样：{"body":"…", "refinements":["…", "…", "…"]}
	const shapeOfRaw = /^\{"body":"[\s\S]*", "refinements":\["[^"]*", "[^"]*", "[^"]*"\]\}$/;
	assert.match(realJoined.raw, shapeOfRaw);
	assert.match(oursJoined.raw, shapeOfRaw);
	assert.equal(ours.at(-1).data["session.response.done"].model, real.at(-1).data["session.response.done"].model);
});

test("视觉智能回答：事件顺序（不含网页引用）与载荷结构和真实抓包一致，JSON 的键、开头和结束时的 model 也一样", { skip: !process.env.SIRI_VISION_HAR && "未设置 SIRI_VISION_HAR" }, () => {
	// 抓包文件是 Surge 导出的 HAR；响应体在第一条记录里
	const har = JSON.parse(readFileSync(process.env.SIRI_VISION_HAR, "utf8"));
	const real = parseFrames(har.log.entries[0].response.content.text).filter(frame => !frame.event.includes("annotations"));
	// 真实回答带网页引用（annotations），我们不带：只比较其余的结构
	const withoutAnnotations = frames => frames.map(frame => ({ ...frame, data: JSON.parse(JSON.stringify(frame.data, (key, value) => (key === "annotations" ? [] : value))) }));
	const ours = parseFrames(buildSiriBody({ text: `这是一包香烟。\n${"内容".repeat(40)}`, continueUrl: "https://relay.test", summary: "香烟介绍", model: SIRI_VISION_MODEL_ID }));
	assert.deepEqual(outline(ours), outline(withoutAnnotations(real)));

	const realJoined = joinDeltas(real);
	assert.deepEqual(Object.keys(joinDeltas(ours).json), Object.keys(realJoined.json));
	assert.match(realJoined.raw, /", "suggestions":\["", "", ""\], "summary": ".*"\}$/);
	const modelOf = (frames, event) => frames.find(frame => frame.event === event).data[event].model;
	assert.equal(modelOf(ours, "session.response.created"), modelOf(real, "session.response.created"));
	assert.equal(modelOf(ours, "session.response.done"), modelOf(real, "session.response.done"));
	assert.equal(modelOf(ours, "session.response.done"), SIRI_VISION_MODEL_ID);
});
