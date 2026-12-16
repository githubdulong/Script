import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ARGUMENTS } from "../src/arguments.mjs";
import { bundleOptions } from "../bundle-options.mjs";
import { ENTRY_PATH, IMAGE_HOST, OAUTH_HOST, PATTERNS, SIRI_HOST } from "../src/constants.mjs";
import { renderLoon, renderModule, renderQuanX, renderShadowrocket, renderStash } from "../src/module.mjs";

/**
 * 五个工具的配置文件：写法对照各工具格式（.sgmodule / .lpx / .quanx.conf / .stoverride / .shadowrocket.sgmodule），
 * 并且彼此对得上：拦截地址、主机名、超时、参数、脚本文件名。
 */
const BASE = "https://raw.example.com/me/repo/main/dist";
const ICON = "https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/icons/siri-llm.png";
const options = { version: "1.2.3", date: "2026-11-05 03:12:00", scriptBase: BASE };
const files = { Surge: renderModule(options), Loon: renderLoon(options), "Quantumult X": renderQuanX(options), Stash: renderStash(options), Shadowrocket: renderShadowrocket(options) };
const HOSTS = [SIRI_HOST, OAUTH_HOST, IMAGE_HOST];
const HOOKS = ["request", "account", "image", "web"];
const names = ARGUMENTS.map(({ name }) => name);
const lines = text => text.split("\n");

/** 取一个 [段] 里的非空行 */
function section(text, title) {
	const all = lines(text);
	const start = all.indexOf(title);
	assert.ok(start >= 0, `缺少 ${title}`);
	const end = all.findIndex((line, index) => index > start && /^\[.*\]$/.test(line));
	return all.slice(start + 1, end === -1 ? undefined : end).filter(Boolean);
}

/** 取 YAML 里一个顶层键下面的行（到下一个顶层键为止） */
function block(text, key) {
	const all = lines(text);
	const start = all.indexOf(`${key}:`);
	assert.ok(start >= 0, `缺少 ${key}:`);
	const end = all.findIndex((line, index) => index > start && /^\S/.test(line));
	return all.slice(start + 1, end === -1 ? undefined : end).filter(Boolean);
}

/** Surge 模块里每个脚本的超时、要不要读请求体、要不要二进制：其它工具要和它一致 */
const surgeHook = name => {
	const line = lines(files.Surge).find(item => item.startsWith(`SiriLLM.${name} = `));
	return { timeout: Number(/timeout=(\d+)/.exec(line)[1]), body: line.includes("requires-body=1"), binary: line.includes("binary-body-mode=1") };
};

test("五个文件：没有 emoji、制表符、回车、行尾空格，结尾只有一个换行", () => {
	for (const [app, text] of Object.entries(files)) {
		assert.ok(!/\p{Extended_Pictographic}/u.test(text), `${app} 不能有 emoji`);
		assert.ok(!/\t|\r| \n/.test(text), `${app} 不能有制表符、回车、行尾空格`);
		assert.ok(text.endsWith("\n") && !text.endsWith("\n\n"), `${app} 结尾只要一个换行`);
	}
});

test("Loon：元信息的顺序和写法同用户的 .lpx（#!key=value，等号两边没有空格），三段按 [Argument] [Script] [MitM] 排", () => {
	const header = lines(files.Loon).filter(line => line.startsWith("#!"));
	assert.deepEqual(
		header.map(line => /^#!([a-z_]+)=\S/.exec(line)?.[1]),
		["name", "desc", "author", "tag", "system", "loon_version", "homepage", "icon", "date"],
	);
	assert.ok(header.includes(`#!icon=${ICON}`));
	assert.ok(header.includes("#!name=Siri 大模型"));
	assert.ok(header.includes("#!author=baby"));
	assert.ok(header.includes("#!system=ios"));
	assert.ok(header.includes("#!loon_version=3.5.1(978)"));
	assert.ok(header.includes("#!date=2026-11-05 03:12:00"));
	assert.deepEqual(lines(files.Loon).filter(line => /^\[.*\]$/.test(line)), ["[Argument]", "[Script]", "[MitM]"]);
	assert.ok(!files.Loon.includes("[Panel]"), "Loon 没有能显示脚本内容的面板");
});

test("Loon [Argument]：每个参数一行、顺序和参数表一致；输入框的默认值、下拉的第一项都是默认值；标题和说明里没有英文逗号", () => {
	const declared = section(files.Loon, "[Argument]").map(line => {
		const match = /^(\w+) = (?:input,"([^"]*)"|select,("[^"]*"(?:,"[^"]*")*)),tag=([^,]+)(?:,desc=([^,]+))?$/.exec(line);
		assert.ok(match, `格式不对：${line}`);
		return { name: match[1], input: match[2], select: match[3]?.split(",").map(item => item.slice(1, -1)), tag: match[4], desc: match[5] };
	});
	assert.deepEqual(
		declared.map(item => item.name),
		names,
	);
	for (const [index, item] of declared.entries()) {
		const { value, options: choices, desc } = ARGUMENTS[index];
		if (choices) {
			assert.ok(choices.includes(value), `${item.name} 的默认值要在选项里`);
			assert.equal(item.select[0], value, `${item.name} 的第一项是默认值`);
			assert.deepEqual([...item.select].sort(), [...choices].sort(), `${item.name} 的选项`);
		} else {
			assert.equal(item.input, value, `${item.name} 的默认值`);
			assert.ok(!/"/.test(value));
		}
		assert.equal(item.tag, desc[0].replaceAll(",", "，"), "标题取说明的第一行");
		assert.ok(!/[├└]/.test(item.desc ?? ""), "说明里不留树形符号");
	}
	assert.deepEqual(
		declared.filter(item => item.select).map(item => item.name),
		["Provider", "RelayFormat", "EnableChat", "EnableCompose", "EnableVision", "EnableAccount", "LogLevel"],
	);
	assert.ok(!/(?:^|\n)\w+ = (?:switch|number)/.test(files.Loon), "开关用 1 / 0 的下拉，值保持文字，和 Surge 一致");
});

test("Loon [Script]：旧语法 http-request <正则> script-path=…，参数顺序同用户的 .lpx；超时、读请求体、二进制和 Surge 一致", () => {
	const scripts = section(files.Loon, "[Script]");
	assert.equal(scripts.length, HOOKS.length);
	const tags = new Set();
	for (const [index, line] of scripts.entries()) {
		const match = /^http-request (\S+) script-path=(\S+), (requires-body=true, )?(binary-body-mode=true, )?timeout=(\d+), tag=([^,]+), argument=\{([\w,]+)\}$/.exec(line);
		assert.ok(match, `格式不对：${line}`);
		const name = HOOKS[index];
		const hook = surgeHook(name);
		assert.equal(match[1], PATTERNS[name]);
		assert.doesNotThrow(() => new RegExp(match[1]));
		assert.equal(match[2], `${BASE}/SiriLLM.${name}.js`);
		assert.equal(Boolean(match[3]), hook.body, `${name} 读请求体`);
		assert.equal(Boolean(match[4]), hook.binary, `${name} 二进制`);
		assert.equal(Number(match[5]), hook.timeout, `${name} 超时`);
		tags.add(match[6]);
		assert.deepEqual(match[7].split(","), name === "image" ? ["LogLevel"] : names, `${name} 拿到的参数`);
	}
	assert.equal(tags.size, HOOKS.length, "每条的标签不重复");
});

test("Quantumult X：远程重写文件，只有规则和 hostname 行，没有段头、注释和参数；要读请求体的用 script-analyze-echo-response，其余用 script-echo-response", () => {
	const all = lines(files["Quantumult X"]);
	assert.ok(!all.some(line => /^\[.*\]$/.test(line)), "远程重写不能带段头，QX 会报 Invalid Line");
	assert.ok(!all.some(line => /^\s*[#;]/.test(line)), "配置里没有注释");
	const rules = all.filter(line => line && !line.startsWith("hostname = "));
	assert.equal(rules.length, HOOKS.length);
	for (const [index, line] of rules.entries()) {
		const match = /^(\S+) url (script-analyze-echo-response|script-echo-response) (\S+)$/.exec(line);
		assert.ok(match, `格式不对：${line}`);
		const name = HOOKS[index];
		assert.equal(match[1], PATTERNS[name]);
		assert.equal(match[2], surgeHook(name).body ? "script-analyze-echo-response" : "script-echo-response", `${name}`);
		assert.equal(match[3], `${BASE}/SiriLLM.${name}.js`);
	}
	assert.deepEqual(all.filter(line => line.startsWith("hostname = ")), [`hostname = ${HOSTS.join(", ")}`]);
});

test("Stash：顶层键的顺序、单引号字符串、日期只取年月日、版本，和用户的 .stoverride 一样的缩进", () => {
	const all = lines(files.Stash);
	assert.deepEqual(
		all.filter(line => /^[a-z-]+:/.test(line)).map(line => line.split(":")[0]),
		["name", "desc", "author", "homepage", "icon", "category", "date", "version", "arguments-version", "arguments", "http", "tiles", "script-providers"],
	);
	for (const key of ["name", "desc", "author", "homepage", "icon", "category", "date", "version"]) {
		assert.match(all.find(line => line.startsWith(`${key}: `)), /^[a-z]+: '(?:[^']|'')*'$/, key);
	}
	assert.ok(all.includes(`icon: '${ICON}'`));
	assert.ok(all.includes("date: '2026-11-05'"));
	assert.ok(all.includes("version: '1.2.3'"));
	assert.ok(all.includes("name: 'Siri 大模型'"));
	assert.ok(all.includes("category: 'AI'"));
	for (const line of all.filter(Boolean)) assert.equal(/^ */.exec(line)[0].length % 2, 0, `缩进不是两个空格的整数倍：${line}`);
	assert.ok(all.includes("arguments-version: 1"));
	assert.ok(files.Stash.includes("覆写参数") && !files.Stash.includes("模块参数") && !files.Stash.includes("插件参数"), "Stash 的说明里用自己的叫法：覆写参数");
});

/** 把 http.script 里的每一项读成对象（只认本文件生成的那种写法：「    - match:」开头，后面是六个空格缩进的键值） */
function stashScripts() {
	const items = [];
	for (const line of block(files.Stash, "http").filter(item => item.startsWith("    - match: ") || item.startsWith("      "))) {
		if (line.startsWith("    - match: ")) items.push({ match: line.slice("    - match: ".length) });
		else {
			const [, key, value] = /^ {6}([\w-]+): (.*)$/.exec(line);
			items.at(-1)[key] = value;
		}
	}
	return items;
}

test("Stash http：mitm 主机和 Surge 一致；script 每项的键和顺序同用户的 .stoverride，match 是单引号里的原样正则，超时等和 Surge 一致", () => {
	const all = lines(files.Stash);
	const from = all.indexOf("  mitm:");
	const to = all.indexOf("  script:");
	assert.deepEqual(all.slice(from + 1, to), HOSTS.map(host => `    - ${host}`));
	const scripts = stashScripts();
	assert.equal(scripts.length, HOOKS.length);
	for (const [index, item] of scripts.entries()) {
		const name = HOOKS[index];
		const hook = surgeHook(name);
		assert.equal(item.match, `'${PATTERNS[name]}'`, "match 原样放进单引号（单引号里反斜杠不转义）");
		assert.equal(item.name, `SiriLLM.${name}`);
		assert.equal(item.type, "request");
		assert.equal(item["require-body"], hook.body ? "true" : undefined);
		assert.equal(item["max-size"] !== undefined, hook.body, "读请求体的才限制大小");
		assert.equal(item["binary-mode"], hook.binary ? "true" : undefined);
		assert.equal(Number(item.timeout), hook.timeout);
		assert.deepEqual(
			Object.keys(item),
			["match", "name", "type", ...(hook.body ? ["require-body", "max-size"] : []), ...(hook.binary ? ["binary-mode"] : []), "timeout", "argument"],
			"键的顺序",
		);
		assert.doesNotThrow(() => new RegExp(PATTERNS[name]));
	}
});

test("Stash：script-providers 里有每个脚本和磁贴用到的名字，地址是脚本文件；磁贴的写法对照官方文档，点一下打开设置面板", () => {
	const all = lines(files.Stash);
	const providers = block(files.Stash, "script-providers");
	const expected = [...HOOKS, "panel"].flatMap(name => [`  SiriLLM.${name}:`, `    url: ${BASE}/SiriLLM.${name}.js`, "    interval: 86400"]);
	assert.deepEqual(providers, expected);
	const declared = new Set(providers.filter(line => /^ {2}\S/.test(line)).map(line => line.trim().slice(0, -1)));
	for (const item of stashScripts()) assert.ok(declared.has(item.name), `${item.name} 要在 script-providers 里`);

	const tile = block(files.Stash, "tiles");
	assert.deepEqual(
		tile.map(line => line.replace(/^ +(- )?/, "").split(":")[0]),
		["name", "interval", "title", "content", "icon", "backgroundColor", "url", "argument"],
	);
	assert.ok(declared.has(tile[0].replace(/^ +- name: /, "")), "磁贴的名字要是 script-providers 里的键");
	assert.ok(tile.includes("    interval: 600"));
	assert.ok(tile.includes("    title: 'Siri 大模型'"));
	assert.match(tile.find(line => line.includes("backgroundColor")), /: '#[0-9A-Fa-f]{6}'$/);
	assert.ok(!/sparkle/i.test(tile.join("\n")), "不用四角星火花");
	const url = /url: '([^']+)'/.exec(tile.find(line => line.startsWith("    url: ")))[1];
	assert.equal(url, `https://${OAUTH_HOST}${ENTRY_PATH}`);
	assert.ok(new RegExp(PATTERNS.web).test(url), "磁贴的地址会被设置面板脚本接住，直接跳到面板");
	assert.ok(all.indexOf("tiles:") > all.indexOf("http:") && all.indexOf("script-providers:") > all.indexOf("tiles:"));
});

test("Shadowrocket：元信息紧凑写法（#!key=value），去掉 [Panel]、engine=webview、#!arguments 和 argument=；[Script] 紧凑无空格且参数与 Surge 一致", () => {
	const header = lines(files.Shadowrocket).filter(line => line.startsWith("#!"));
	assert.deepEqual(
		header.map(line => /^#!([a-z_]+)=\S/.exec(line)?.[1]),
		["name", "desc", "author", "system", "category", "version", "date", "icon"],
	);
	assert.ok(header.includes(`#!icon=${ICON}`));
	assert.ok(header.includes("#!name=Siri 大模型"));
	assert.ok(header.includes("#!author=baby"));
	assert.ok(header.includes("#!system=ios"));
	assert.ok(header.includes("#!version=1.2.3"));
	assert.ok(header.includes("#!date=2026-11-05 03:12:00"));
	assert.deepEqual(lines(files.Shadowrocket).filter(line => /^\[.*\]$/.test(line)), ["[Script]", "[MITM]"]);
	for (const forbidden of ["[Panel]", "engine=webview", "#!arguments", "argument="]) assert.ok(!files.Shadowrocket.includes(forbidden), `Shadowrocket 不能包含 ${forbidden}`);

	const scripts = section(files.Shadowrocket, "[Script]");
	assert.equal(scripts.length, HOOKS.length);
	for (const [index, line] of scripts.entries()) {
		const name = HOOKS[index];
		const hook = surgeHook(name);
		const match = new RegExp(`^SiriLLM\\.${name} = type=http-request,pattern=(\\S+),script-path=(\\S+?)(,requires-body=true,max-size=(\\d+))?(,binary-body-mode=1)?,timeout=(\\d+)$`).exec(line);
		assert.ok(match, `格式不对：${line}`);
		assert.equal(match[1], PATTERNS[name]);
		assert.equal(match[2], `${BASE}/SiriLLM.${name}.js`);
		assert.equal(Boolean(match[3]), hook.body, `${name} 读请求体`);
		assert.equal(Boolean(match[5]), hook.binary, `${name} 二进制`);
		assert.equal(Number(match[6]), hook.timeout, `${name} 超时`);
	}
});

test("五个文件里的主机名一样、拦截地址都是 constants 里的那四条、脚本文件名都是打包出来的那几个", () => {
	const hostLists = {
		Surge: /hostname = %APPEND% (.*)/.exec(files.Surge)[1],
		Loon: section(files.Loon, "[MitM]")[0].slice("hostname = ".length),
		"Quantumult X": lines(files["Quantumult X"]).find(line => line.startsWith("hostname = ")).slice("hostname = ".length),
		Stash: HOSTS.join(", "),
		Shadowrocket: /hostname = %APPEND% (.*)/.exec(files.Shadowrocket)[1],
	};
	for (const [app, list] of Object.entries(hostLists)) assert.equal(list, HOSTS.join(", "), app);
	for (const pattern of Object.values(PATTERNS)) {
		for (const app of ["Surge", "Loon", "Quantumult X", "Shadowrocket"]) assert.ok(files[app].includes(pattern), `${app} 缺少 ${pattern}`);
		assert.ok(files.Stash.includes(`'${pattern}'`));
	}
	const bundled = new Set(Object.keys(bundleOptions.entryPoints).map(name => `${name}.js`));
	for (const [app, text] of Object.entries(files)) {
		for (const file of text.match(/SiriLLM\.[a-z]+\.js/g)) assert.ok(bundled.has(file), `${app} 引用了不存在的脚本 ${file}`);
	}
});

test("脚本路径：不给网址前缀就是文件名；前缀末尾有斜杠也不会出现双斜杠", () => {
	const local = { loon: renderLoon({ date: "d" }), quanx: renderQuanX({}), stash: renderStash({ version: "1", date: "d" }), shadowrocket: renderShadowrocket({ version: "1", date: "d" }) };
	for (const name of HOOKS) {
		assert.ok(local.loon.includes(`script-path=SiriLLM.${name}.js,`), `Loon ${name}`);
		assert.ok(local.quanx.includes(` SiriLLM.${name}.js\n`), `QX ${name}`);
		assert.ok(local.stash.includes(`    url: SiriLLM.${name}.js\n`), `Stash ${name}`);
		assert.ok(local.shadowrocket.includes(`script-path=SiriLLM.${name}.js,`), `Shadowrocket ${name}`);
	}
	const slash = {
		loon: renderLoon({ date: "d", scriptBase: `${BASE}/` }),
		quanx: renderQuanX({ scriptBase: `${BASE}/` }),
		stash: renderStash({ version: "1", date: "d", scriptBase: `${BASE}/` }),
		shadowrocket: renderShadowrocket({ version: "1", date: "d", scriptBase: `${BASE}/` }),
	};
	for (const [app, text] of Object.entries(slash)) {
		assert.ok(text.includes(`${BASE}/SiriLLM.request.js`), app);
		assert.ok(!/[^:]\/\/SiriLLM/.test(text) && !text.includes("dist//"), `${app} 不能有双斜杠`);
	}
});

test("图标：给了脚本前缀就写本仓库图标地址，没给就不写；Quantumult X 没有图标字段", () => {
	const expected = { Surge: `#!icon = ${ICON}`, Loon: `#!icon=${ICON}`, Stash: `icon: '${ICON}'`, Shadowrocket: `#!icon=${ICON}` };
	const render = scriptBase => ({
		Surge: renderModule({ version: "1", date: "d", scriptBase }),
		Loon: renderLoon({ date: "d", scriptBase }),
		Stash: renderStash({ version: "1", date: "d", scriptBase }),
		Shadowrocket: renderShadowrocket({ version: "1", date: "d", scriptBase }),
	});
	for (const scriptBase of [BASE, `${BASE}/`]) {
		for (const [app, text] of Object.entries(render(scriptBase))) assert.ok(lines(text).includes(expected[app]), `${app} 前缀 ${scriptBase}`);
	}
	for (const scriptBase of ["", "https://raw.example.com/me/repo/main/scripts"]) {
		for (const [app, text] of Object.entries(render(scriptBase))) assert.ok(!/^(#!icon|icon:)/m.test(text), `${app} 前缀「${scriptBase}」不写图标`);
	}
	assert.ok(!/icon/i.test(files["Quantumult X"]));
});

test("docs/icon.png：PNG 格式、正方形、带透明通道", () => {
	const png = readFileSync(new URL("../docs/icon.png", import.meta.url));
	assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	const width = png.readUInt32BE(16);
	assert.equal(png.readUInt32BE(20), width);
	assert.ok(width >= 256);
	assert.equal(png[25], 6, "颜色类型 6 是 RGBA");
});

test("说明：Loon 提到插件参数和设置面板的入口，Stash 提到覆写参数、设置面板的入口和磁贴，Shadowrocket 只提设置面板；都不再说 Surge 的面板", () => {
	const desc = text => lines(text).find(line => line.startsWith("#!desc") || line.startsWith("desc:"));
	assert.ok(desc(files.Loon).includes("插件参数") && desc(files.Loon).includes("iOS 设置 > 千问 > 反馈与申诉"));
	assert.ok(desc(files.Stash).includes("覆写参数") && desc(files.Stash).includes("磁贴") && desc(files.Stash).includes("iOS 设置 > 千问 > 反馈与申诉"));
	assert.ok(desc(files.Shadowrocket).includes("设置面板") && desc(files.Shadowrocket).includes("iOS 设置 > 千问 > 反馈与申诉"));
	for (const app of ["Loon", "Stash", "Shadowrocket"]) assert.ok(!files[app].includes("Surge"), `${app} 的文件里不该出现 Surge`);
});
