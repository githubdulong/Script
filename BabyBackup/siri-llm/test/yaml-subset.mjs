/**
 * 只认本项目生成的 .stoverride 那种写法的 YAML 解析器：块映射、块序列、单引号字符串、true / false、整数、普通字符串。
 * 别的写法一律抛错（制表符、奇数缩进、注释、[] {} 流式、双引号、锚点、重复键、会被 YAML 解释成别的类型的裸词），
 * 免得生成出来的文件靠宽松的解析器蒙混过关。
 */

const KEY = /^([A-Za-z_][\w.-]*):(?: (.*))?$/;
const DASH = /^-(?: |$)/;
const AMBIGUOUS = /^(?:~|null|y|n|yes|no|on|off|true|false)$/i;

/**
 * @param {string} text YAML 文本
 * @returns {unknown} 解析结果：映射是对象（键按写的顺序），序列是数组
 * @throws {Error} 遇到不认的写法
 */
export function parseYaml(text) {
	const rows = [];
	for (const [index, raw] of text.split("\n").entries()) {
		const where = `第 ${index + 1} 行`;
		if (raw.includes("\t")) throw new Error(`${where}：有制表符`);
		if (/\s$/.test(raw)) throw new Error(`${where}：行尾有空白`);
		if (!raw) continue;
		const indent = raw.length - raw.trimStart().length;
		if (indent % 2) throw new Error(`${where}：缩进不是 2 的整数倍`);
		if (raw[indent] === "#") throw new Error(`${where}：不认注释`);
		rows.push({ indent, content: raw.slice(indent), where });
	}
	if (rows.length === 0) throw new Error("没有内容");

	let at = 0;
	const fail = (row, message) => {
		throw new Error(`${row.where}：${message}`);
	};

	function scalar(value, row) {
		if (value.startsWith("'")) {
			const found = /^'((?:[^']|'')*)'$/.exec(value);
			if (!found) fail(row, `单引号字符串没写对：${value}`);
			return found[1].replaceAll("''", "'");
		}
		if (value === "true" || value === "false") return value === "true";
		if (/^(?:0|-?[1-9]\d*)$/.test(value)) return Number(value);
		if (/^[-+.\d]/.test(value)) fail(row, `像数字又不是整数，要加单引号：${value}`);
		if (/^[[\]{},&*#?|<>=!%@`"]/.test(value)) fail(row, `不认这种开头：${value}`);
		if (/: | #|:$/.test(value)) fail(row, `裸字符串里有「: 」「 #」或结尾的冒号：${value}`);
		if (AMBIGUOUS.test(value)) fail(row, `会被解释成别的类型，要加单引号：${value}`);
		return value;
	}

	function block(indent) {
		const row = rows[at];
		if (!row || row.indent !== indent) throw new Error(`缩进对不上，应该是 ${indent} 个空格${row ? `：${row.where}` : ""}`);
		return DASH.test(row.content) ? sequence(indent) : mapping(indent);
	}

	function mapping(indent) {
		const result = {};
		while (rows[at]?.indent === indent && !DASH.test(rows[at].content)) {
			const row = rows[at++];
			const found = KEY.exec(row.content);
			if (!found) fail(row, `不是「键: 值」：${row.content}`);
			const [, key, rest] = found;
			if (Object.hasOwn(result, key)) fail(row, `重复的键 ${key}`);
			if (rest === undefined) {
				if (!(rows[at]?.indent > indent)) fail(row, `${key} 后面没有内容`);
				result[key] = block(indent + 2);
			} else result[key] = scalar(rest, row);
		}
		if (rows[at]?.indent > indent) fail(rows[at], "缩进多了");
		return result;
	}

	function sequence(indent) {
		const items = [];
		while (rows[at]?.indent === indent && DASH.test(rows[at].content)) {
			const row = rows[at];
			const rest = row.content.slice(2);
			if (!rest) fail(row, "「-」后面没有内容");
			if (KEY.test(rest)) {
				// 「- 键: 值」：把这一行当成缩进多两格的映射的第一行，后面同缩进的键都是这一项的
				rows[at] = { indent: indent + 2, content: rest, where: row.where };
				items.push(mapping(indent + 2));
			} else {
				at++;
				items.push(scalar(rest, row));
			}
		}
		if (rows[at]?.indent > indent) fail(rows[at], "缩进多了");
		return items;
	}

	const root = block(0);
	if (at !== rows.length) fail(rows[at], "多出来的内容");
	return root;
}
