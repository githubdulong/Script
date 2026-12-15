import assert from "node:assert/strict";
import { test } from "node:test";
import { ARGUMENTS } from "../src/arguments.mjs";
import { parseArgument, resolveConfig } from "../src/config.mjs";
import { renderStash } from "../src/module.mjs";
import { parseYaml } from "./yaml-subset.mjs";

/**
 * Stash 的覆写参数（官方文档 stash.wiki/configuration/override 的「覆写参数」一节）：
 * 顶层 arguments-version: 1 加 arguments；类型 input / select / switch；脚本的 argument 用 ${args.名称|json} 拼成 JSON 文本。
 * 这里按文档的规则逐条核对生成的文件，再模拟 Stash 的代入，看脚本收到的参数和默认值、填写的值都对得上。
 */
const text = renderStash({ version: "1.2.3", date: "2026-11-05 03:12:00", scriptBase: "https://raw.example.com/me/repo/main/dist" });
const doc = parseYaml(text);
const declared = doc.arguments;
const names = ARGUMENTS.map(({ name }) => name);
const SWITCHES = ["EnableChat", "EnableCompose", "EnableVision", "EnableAccount"];
const SELECTS = ["Provider", "ClaudeAuth", "OpenAIAuth", "RelayFormat", "LogLevel"];
const ALLOWED = {
	input: ["type", "title", "description", "default", "required", "value-type", "min-length", "max-length", "minimum", "maximum"],
	select: ["type", "title", "description", "default", "required", "options"],
	switch: ["type", "title", "description", "default"],
};

test("arguments：版本固定 1，参数名和顺序同参数表，名字合规（字母开头、字母数字下划线、最长 64）", () => {
	assert.equal(doc["arguments-version"], 1);
	assert.deepEqual(Object.keys(declared), names);
	for (const name of names) assert.match(name, /^[A-Za-z][A-Za-z0-9_]{0,63}$/);
});

test("arguments：类型——四个接管开关是 switch，三个固定选项的是 select，其余是 input；只用文档里有的字段，title 取说明第一行", () => {
	for (const { name, desc } of ARGUMENTS) {
		const item = declared[name];
		const kind = SWITCHES.includes(name) ? "switch" : SELECTS.includes(name) ? "select" : "input";
		assert.equal(item.type, kind, name);
		for (const key of Object.keys(item)) assert.ok(ALLOWED[kind].includes(key), `${name} 不该有字段 ${key}`);
		assert.equal(item.title, desc[0], name);
		assert.ok(item.description === undefined || (typeof item.description === "string" && item.description), `${name} 的 description 要么没有要么不是空的`);
		assert.equal(item.required, undefined, `${name} 都不是必填：没填的有自己的提示`);
	}
});

test("arguments：默认值——input 是字符串（空的不写，Stash 里没有默认值的文本参数就是空串），select 是某个选项，switch 是布尔，都同 Surge / Loon 的默认值", () => {
	for (const { name, value } of ARGUMENTS) {
		const item = declared[name];
		if (item.type === "input") {
			if (value === "") assert.ok(!("default" in item), `${name} 默认是空的，不写 default`);
			else assert.equal(item.default, value, `${name}（字符串，不能被 YAML 当成数字）`);
		} else if (item.type === "select") {
			assert.equal(item.default, value, name);
			assert.ok(item.options.some(option => option.value === item.default), `${name} 的默认值要是选项之一`);
		} else {
			assert.equal(item.default, value === "1", `${name}（布尔）`);
		}
	}
	assert.equal(declared.Timeout.default, "60");
	assert.equal(declared.AccountText.default, "{model} · {balance}");
});

test("arguments：select 的选项——值是字符串且不重复，和参数表里的选项一致，文字里没有「（默认）」", () => {
	for (const { name, options } of ARGUMENTS.filter(({ name }) => SELECTS.includes(name))) {
		const values = declared[name].options.map(option => option.value);
		assert.deepEqual(values, options, name);
		assert.equal(new Set(values).size, values.length, `${name} 的选项值不能重复`);
		for (const option of declared[name].options) {
			assert.deepEqual(Object.keys(option).filter(key => key !== "value" && key !== "label"), []);
			assert.equal(typeof option.value, "string");
			assert.ok(option.label && !option.label.includes("（默认）"), `${name}.${option.value}`);
		}
	}
	assert.deepEqual(declared.Provider.options[0], { value: "grok", label: "Grok（xAI）" });
	assert.deepEqual(declared.Provider.options.at(-1), { value: "relay", label: "普通中转（OpenAI 兼容）" });
	assert.equal(declared.LogLevel.options.find(option => option.value === "WARN").label, "警告及以上");
	assert.equal(declared.LogLevel.options.find(option => option.value === "OFF").value, "OFF", "OFF 加了引号，不会被当成布尔");
});

test("arguments：说明文字——开关写清开和关各是什么，选项的说明不重复列选项，没有 ${ 之类会被误当成引用的写法", () => {
	assert.equal(declared.EnableChat.description, "开启：用你的模型回答；关闭：原样交给千问");
	assert.equal(declared.EnableVision.description, "开启：用你的模型识图，模型必须能识图；关闭：原样交给千问");
	assert.equal(declared.EnableAccount.description, "开启：显示「模型名 · 余额」；关闭：显示千问原来的账号");
	assert.equal(declared.Provider.description, "想换一家，只改这一项。");
	assert.equal(declared.LogLevel.description, undefined);
	assert.ok(!("default" in declared.MaxTokens));
	for (const item of Object.values(declared)) {
		for (const field of [item.title, item.description ?? "", ...(item.options ?? []).map(option => option.label)]) assert.ok(!field.includes("${"), field);
	}
});

/** 一个 argument 模板里引用的参数：[[名称, 过滤器]] */
const references = template => [...template.matchAll(/\$\{args\.([A-Za-z][A-Za-z0-9_]*)(?:\|([a-z]+))?\}/g)].map(match => [match[1], match[2]]);

/** 每个脚本和磁贴的 argument：全是声明过的参数，用 |json，拼出来的是一个 JSON 对象；只要日志等级的图片脚本只带这一项 */
const carriers = [
	...doc.http.script.map(item => ({ label: item.name, item, names: item.name === "SiriLLM.image" ? ["LogLevel"] : names })),
	...doc.tiles.map(item => ({ label: `磁贴 ${item.name}`, item, names })),
];

test("argument：每个脚本和磁贴都有，引用的都是声明过的参数、都用 |json，别处不引用", () => {
	assert.equal(carriers.length, 5);
	for (const { label, item, names: expected } of carriers) {
		assert.equal(typeof item.argument, "string", label);
		assert.deepEqual(references(item.argument).map(([name]) => name), expected, label);
		for (const [name, filter] of references(item.argument)) {
			assert.ok(name in declared, `${label} 引用了没声明的 ${name}`);
			assert.equal(filter, "json", `${label}.${name}`);
		}
		const template = `{${expected.map(name => `"${name}":\${args.${name}|json}`).join(",")}}`;
		assert.equal(item.argument, template, `${label} 的模板就是 {"名称":\${args.名称|json},…}`);
	}
	const lines = text.split("\n").filter(line => line.includes("${"));
	assert.equal(lines.length, carriers.length);
	for (const line of lines) assert.match(line, /^ +argument: '\{.*\}'$/);
	assert.ok(!text.includes("$${"), "不需要转义");
});

/** 按文档的规则代入：|json 把字符串编码成 JSON 字符串，布尔值照原样输出 */
const substitute = (template, values) => template.replace(/\$\{args\.(\w+)\|json\}/g, (_, name) => JSON.stringify(values[name]));

/** 用户什么都没改时 Stash 给出的值：有 default 用 default，文本没有就是空串，开关没有就是 false */
const defaults = () => Object.fromEntries(Object.entries(declared).map(([name, item]) => [name, item.default ?? (item.type === "switch" ? false : "")]));

test("代入：什么都没改，每个脚本收到的参数和 Surge 模块的默认值一样（开关 true 就是 1）", () => {
	for (const { label, item, names: expected } of carriers) {
		const argument = substitute(item.argument, defaults());
		assert.doesNotThrow(() => JSON.parse(argument), label);
		const args = parseArgument(argument);
		assert.deepEqual(Object.keys(args), expected, label);
		for (const name of expected) assert.equal(args[name], ARGUMENTS.find(item => item.name === name).value, `${label}.${name}`);
	}
});

test("代入：值里有引号、换行、反斜杠、& = % +、{{{ }}}、花括号、${args.x} 字样，脚本收到的和填的一模一样；开关反过来也对", () => {
	const tricky = 'a "b" \\ c\nd & e=f %41 + {{{X}} {g} ${args.GrokKey} ${args.Provider|json} 末尾';
	const values = defaults();
	const expected = {};
	for (const [name, item] of Object.entries(declared)) {
		if (item.type === "input") values[name] = expected[name] = tricky;
		else if (item.type === "switch") {
			values[name] = !item.default;
			expected[name] = values[name] ? "1" : "0";
		} else values[name] = expected[name] = item.options.find(option => option.value !== item.default).value;
	}
	const args = parseArgument(substitute(carriers[0].item.argument, values));
	assert.deepEqual(args, expected);
	assert.equal(args.EnableChat, "0");
});

test("代入：填好中转，脚本里解析出的配置能用（模型名、地址、格式、超时都对）", () => {
	const values = { ...defaults(), Provider: "relay", RelayURL: "https://example.com", RelayKey: "k=1&2", RelayModel: "m-1", RelayFormat: "anthropic", Timeout: "75", EnableVision: false };
	const args = parseArgument(substitute(carriers[0].item.argument, values));
	const cfg = resolveConfig(args);
	assert.equal(cfg.ok, true);
	assert.deepEqual([cfg.provider, cfg.format, cfg.baseURL, cfg.key, cfg.model, cfg.timeout], ["relay", "anthropic", "https://example.com/v1", "k=1&2", "m-1", 75]);
	assert.equal(args.EnableVision, "0");
});
