import assert from "node:assert/strict";
import { test } from "node:test";
import { parseYaml } from "./yaml-subset.mjs";

test("parseYaml：映射、序列、嵌套、单引号里的两个单引号、true / false / 整数 / 普通字符串", () => {
	const text = ["name: 'it''s'", "n: 12", "zero: 0", "neg: -3", "on: true", "off: false", "url: https://example.com/a?b=c", "", "list:", "  - one", "  - 'two: 2'", "  - key: v", "    other: 'x'", "  - 3", "map:", "  inner:", "    deep: 'd'", ""].join("\n");
	assert.deepEqual(parseYaml(text), {
		name: "it's",
		n: 12,
		zero: 0,
		neg: -3,
		on: true,
		off: false,
		url: "https://example.com/a?b=c",
		list: ["one", "two: 2", { key: "v", other: "x" }, 3],
		map: { inner: { deep: "d" } },
	});
	assert.deepEqual(Object.keys(parseYaml("b: 1\na: 2\n")), ["b", "a"], "键按写的顺序");
});

test("parseYaml：序列项里的映射可以带子块（选项列表的写法）", () => {
	const text = ["args:", "  a:", "    options:", "      - value: 'x'", "        label: 'X'", "      - value: 'y'", "    default: 'x'", ""].join("\n");
	assert.deepEqual(parseYaml(text), { args: { a: { options: [{ value: "x", label: "X" }, { value: "y" }], default: "x" } } });
});

test("parseYaml：不认的写法一律抛错，而且是因为这个原因抛的", () => {
	const bad = [
		["a:\t1\n", /制表符/],
		["a:\n b: 1\n", /2 的整数倍/],
		["a: 1 \n", /行尾有空白/],
		["# hi\na: 1\n", /注释/],
		["a: [1, 2]\n", /不认这种开头/],
		["a: {b: 1}\n", /不认这种开头/],
		['a: "x"\n', /不认这种开头/],
		["a: &x 1\n", /不认这种开头/],
		["a: |\n  x\n", /不认这种开头/],
		["a: 'x\n", /单引号字符串没写对/],
		["a: 'x'y\n", /单引号字符串没写对/],
		["a: 1\na: 2\n", /重复的键 a/],
		["a:\nb: 1\n", /a 后面没有内容/],
		["a:\n- 1\n", /a 后面没有内容/],
		["a: 1\n  b: 2\n", /缩进多了/],
		["a:\n    b: 1\n", /缩进对不上/],
		["a: yes\n", /加单引号/],
		["a: null\n", /加单引号/],
		["a: True\n", /加单引号/],
		["a: 1.5\n", /加单引号/],
		["a: 007\n", /加单引号/],
		["a: 1password\n", /加单引号/],
		["a: b: c\n", /裸字符串里有/],
		["a: b #c\n", /裸字符串里有/],
		["a:\n  -\n", /「-」后面没有内容/],
		["just words\n", /不是「键: 值」/],
		["\n\n", /没有内容/],
		["a: 1\n- 2\n", /多出来的内容/],
	];
	for (const [text, reason] of bad) assert.throws(() => parseYaml(text), reason, JSON.stringify(text));
});
