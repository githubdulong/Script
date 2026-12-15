import assert from "node:assert/strict";
import { test } from "node:test";
import { BLANK_REFINEMENTS, DEFAULT_COMPOSE_PROMPT, DEFAULT_REFINEMENTS, composeSystem, splitCompose } from "../src/compose.mjs";

test("composeSystem：提示词在前，输出格式的要求一定附在后面（自定义的提示词也一样）", () => {
	for (const persona of [DEFAULT_COMPOSE_PROMPT, "你是一个爱用比喻的写作助手。"]) {
		const system = composeSystem(persona);
		assert.ok(system.startsWith(`${persona}\n\n回答的格式：`));
		assert.ok(system.includes("另起一行只写 @@@"), "要求模型用 @@@ 单独成行来分隔正文和建议");
		assert.ok(system.includes("3 行"), "要三条建议");
		assert.ok(system.includes("不要写别的内容"));
	}
});

test("内置创作提示词：直接给成品、不反问、改稿给全文、日期以当前时间为准、不用 emoji", () => {
	assert.match(DEFAULT_COMPOSE_PROMPT, /直接给出完整的成品，不要寒暄/);
	assert.match(DEFAULT_COMPOSE_PROMPT, /用【】标出来，不要反问/);
	assert.match(DEFAULT_COMPOSE_PROMPT, /输出修改后的完整全文/);
	assert.match(DEFAULT_COMPOSE_PROMPT, /以系统提示最后给出的「当前时间」为准/);
	assert.match(DEFAULT_COMPOSE_PROMPT, /不要使用 emoji/);
	assert.ok(!DEFAULT_COMPOSE_PROMPT.includes("Siri"), "创作不是 Siri 对话，别让模型以为自己是 Siri 背后的助手");
	assert.ok(DEFAULT_COMPOSE_PROMPT.split("\n").every(line => line === line.trim() && line !== ""));
});

test("默认建议：三条、不重复、都不超过 15 个字（和要求模型写的一样）；出错时用的是三个空字符串", () => {
	assert.equal(DEFAULT_REFINEMENTS.length, 3);
	assert.equal(new Set(DEFAULT_REFINEMENTS).size, 3);
	for (const item of DEFAULT_REFINEMENTS) assert.ok(Array.from(item).length <= 15, item);
	assert.deepEqual(BLANK_REFINEMENTS, ["", "", ""]);
});

test("splitCompose：正文、单独一行的 @@@、三条建议", () => {
	const result = splitCompose("尊敬的老板：\n我想请假一天。\n@@@\n改成更简短的版本\n换成更正式的语气\n改成要点列表");
	assert.deepEqual(result, { body: "尊敬的老板：\n我想请假一天。", refinements: ["改成更简短的版本", "换成更正式的语气", "改成要点列表"] });
});

test("splitCompose：建议前面的列表符号、编号、引号都会去掉", () => {
	const result = splitCompose(["正文", "@@@", "1. 改成更简短的版本", "- 换成更正式的语气", "「改成要点列表」"].join("\n"));
	assert.deepEqual(result.refinements, ["改成更简短的版本", "换成更正式的语气", "改成要点列表"]);
	const others = splitCompose(["正文", "@@@", "2、更口语化", "• 加一个标题", '"缩成一句话"'].join("\n"));
	assert.deepEqual(others.refinements, ["更口语化", "加一个标题", "缩成一句话"]);
	const mixed = splitCompose(["正文", "@@@", "3）分成三段", "  * 去掉客套话", "“加上结尾”"].join("\n"));
	assert.deepEqual(mixed.refinements, ["分成三段", "去掉客套话", "加上结尾"]);
});

test("splitCompose：建议不够三条就用默认的补齐（不会和已有的重复）；多了只取前三；重复的去掉", () => {
	assert.deepEqual(splitCompose("正文\n@@@\n更简短").refinements, ["更简短", "改成更简短的版本", "换成更正式的语气"]);
	assert.deepEqual(splitCompose("正文\n@@@\n换成更正式的语气").refinements, ["换成更正式的语气", "改成更简短的版本", "换成更口语化的语气"]);
	assert.deepEqual(splitCompose("正文\n@@@").refinements, DEFAULT_REFINEMENTS);
	assert.deepEqual(splitCompose("正文\n@@@\n甲\n乙\n丙\n丁\n戊").refinements, ["甲", "乙", "丙"]);
	assert.deepEqual(splitCompose("正文\n@@@\n甲\n甲\n乙").refinements, ["甲", "乙", "改成更简短的版本"]);
});

test("splitCompose：模型没有按格式写（没有分隔行）：整段都是正文，建议用默认的", () => {
	const result = splitCompose("  写好的正文\n第二行  \n");
	assert.deepEqual(result, { body: "写好的正文\n第二行", refinements: DEFAULT_REFINEMENTS });
	assert.deepEqual(splitCompose("").refinements, DEFAULT_REFINEMENTS);
	assert.equal(splitCompose("  \n \n").body, "");
});

test("splitCompose：分隔行前后有空格、多写几个 @ 也认；正文里行内的 @@@、只有两个 @、@@@ 后面还跟着字的行不算分隔行", () => {
	// 模型有时会给分隔行套上 Markdown 的加粗、引用、行内代码、分割线符号
	for (const divider of ["@@@", "@@@@", "  @@@  ", "\t@@@@@\t", "**@@@**", "> @@@", "`@@@`", "---@@@---", "__@@@__"]) {
		assert.deepEqual(splitCompose(`正文\n${divider}\n甲\n乙\n丙`), { body: "正文", refinements: ["甲", "乙", "丙"] }, JSON.stringify(divider));
	}
	for (const notDivider of ["邮箱 a@@@b.com", "@@", "@@@ 修改建议", "请@@@我"]) {
		const text = `第一行\n${notDivider}\n第三行`;
		assert.equal(splitCompose(text).body, text, notDivider);
	}
});

test("splitCompose：有多个分隔行时，以最后一个为界（正文里写了一行 @@@ 也不会被误拆）", () => {
	const result = splitCompose("第一部分\n@@@\n第二部分\n@@@\n甲\n乙\n丙");
	assert.deepEqual(result, { body: "第一部分\n@@@\n第二部分", refinements: ["甲", "乙", "丙"] });
});

test("splitCompose：Windows 换行、空行、首尾空白都能处理", () => {
	assert.deepEqual(splitCompose("\n\n正文第一行\r\n正文第二行\r\n\r\n@@@\r\n\r\n甲\r\n\r\n乙\r\n"), { body: "正文第一行\n正文第二行", refinements: ["甲", "乙", "改成更简短的版本"] });
});

test("splitCompose：分隔行在最前面时正文是空的（调用方要当作模型没写出内容）", () => {
	assert.deepEqual(splitCompose("@@@\n甲\n乙\n丙"), { body: "", refinements: ["甲", "乙", "丙"] });
});

test("splitCompose：一条建议最多 30 个字；整理完是空的行（只有符号）被丢掉", () => {
	const long = splitCompose(`正文\n@@@\n${"字".repeat(50)}\n乙\n丙`);
	assert.equal(Array.from(long.refinements[0]).length, 30);
	assert.deepEqual(splitCompose("正文\n@@@\n-\n「」\n乙").refinements, ["乙", "改成更简短的版本", "换成更正式的语气"]);
});

test("splitCompose：每次返回的是新数组，改它不会影响默认建议", () => {
	const first = splitCompose("没有分隔行");
	first.refinements.push("多出来的");
	first.refinements[0] = "被改掉了";
	assert.deepEqual(splitCompose("没有分隔行").refinements, ["改成更简短的版本", "换成更正式的语气", "换成更口语化的语气"]);
	assert.deepEqual(DEFAULT_REFINEMENTS, ["改成更简短的版本", "换成更正式的语气", "换成更口语化的语气"]);
});
