import assert from "node:assert/strict";
import { test } from "node:test";
import { STYLE } from "../src/web-style.mjs";

/**
 * 玻璃质感的样式：半透明的卡片压在彩色渐变上，最怕的是字看不清。
 * 这里把样式里的颜色变量读出来，按「玻璃盖在渐变上」算出各种底色，核对文字的对比度（WCAG：正文 4.5:1）。
 */

/** 取样式里 from 之后的第一个 :root 块的内容（这些块里没有嵌套的花括号） */
const rootBlock = (from = 0) => {
	const open = STYLE.indexOf(":root{", from) + ":root".length;
	return STYLE.slice(open + 1, STYLE.indexOf("}", open));
};

/** "--a:1;--b:rgba(1,2,3,.5)" 转成 { "--a": "1", "--b": "rgba(1,2,3,.5)" } */
const variables = text =>
	Object.fromEntries(
		text
			.split(";")
			.filter(Boolean)
			.map(item => {
				const at = item.indexOf(":");
				return [item.slice(0, at).trim(), item.slice(at + 1).trim()];
			}),
	);

const LIGHT = variables(rootBlock());
const DARK = { ...LIGHT, ...variables(rootBlock(STYLE.indexOf("@media (prefers-color-scheme:dark)"))) };

/** 把值里的 var(--名字) 换成变量的值 */
const resolve = (text, vars) => {
	let out = text;
	for (let round = 0; round < 5 && out.includes("var("); round++) out = out.replace(/var\((--[a-z0-9-]+)\)/g, (_, name) => vars[name]);
	return out;
};

/** "#rgb"、"#rrggbb" 或 "rgba(r,g,b,a)" 转成 { r, g, b, a } */
function color(text, vars) {
	const value = resolve(text, vars).trim().toLowerCase();
	const hex = /^#([0-9a-f]{6}|[0-9a-f]{3})$/.exec(value);
	if (hex) {
		const full = hex[1].length === 3 ? [...hex[1]].map(digit => digit + digit).join("") : hex[1];
		const n = Number.parseInt(full, 16);
		return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 };
	}
	const rgba = /^rgba?\(([^)]*)\)$/.exec(value);
	if (rgba) {
		const [r, g, b, a = 1] = rgba[1].split(",").map(Number);
		return { r, g, b, a };
	}
	throw new Error(`认不出的颜色：${text}`);
}

/** top 盖在 bottom 上的结果（bottom 当作不透明） */
const over = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });

const channel = value => {
	const s = value / 255;
	return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = ({ r, g, b }) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a, b) => {
	const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (high + 0.05) / (low + 0.05);
};

/**
 * 玻璃底下可能出现的底色。背景是固定的一层渐变：最上面是几个「球」（中心和边上是两种颜色），下面是几团半透明的「色块」，再下面是背景色。
 * 球彼此隔得很远不会叠在一起，色块可能叠在一起（同一个地方最多两团）：所以底色 = 背景色 + 至多两团色块叠在一起，再可选地盖上一个球的某个颜色。
 * @param {Record<string,string>} vars 一套变量
 * @returns {{name:string,color:{r:number,g:number,b:number,a:number}}[]} 底色
 */
function backdrops(vars) {
	const bg = color(vars["--bg"], vars);
	const layers = resolve(vars["--mesh"], vars)
		.split("radial-gradient(")
		.filter(Boolean)
		.map(layer => (layer.match(/#[0-9a-f]{6}\b|rgba?\([^)]*\)/gi) ?? []).map(text => ({ text, color: color(text, vars) })).filter(stop => stop.color.a >= 0.05));
	const blobs = layers.filter(layer => layer.length === 1).map(layer => layer[0]);
	const orbs = layers.filter(layer => layer.length > 1).flat();
	assert.ok(blobs.length >= 3 && orbs.length >= 4, "渐变里应该有几个球和几团色块");

	const grounds = [];
	for (let mask = 0; mask < 1 << blobs.length; mask++) {
		if (mask.toString(2).replaceAll("0", "").length > 2) continue; // 色块的中心在四个角上，同一个地方最多叠两团
		let ground = bg;
		const used = [];
		for (let index = blobs.length - 1; index >= 0; index--) {
			if (mask & (1 << index)) {
				ground = over(blobs[index].color, ground);
				used.unshift(blobs[index].text);
			}
		}
		grounds.push({ name: used.length ? `色块 ${used.join(" + ")}` : "背景色", color: ground });
	}
	return [...grounds, ...grounds.flatMap(ground => orbs.map(orb => ({ name: `球 ${orb.text} 盖在（${ground.name}）上`, color: over(orb.color, ground.color) })))];
}

/** 一个玻璃面（卡片、导航、弹层）在各种底色下的样子，有高光和没有高光各算一遍 */
function surfaces(vars, token) {
	const glass = color(vars[token], vars);
	const sheen = color(vars["--sheen"], vars);
	return backdrops(vars).flatMap(({ name, color: backdrop }) => {
		const base = over(glass, backdrop);
		return [
			{ name: `${token} 在 ${name} 上`, color: base },
			{ name: `${token} 加高光，在 ${name} 上`, color: over(sheen, base) },
		];
	});
}

/** 某个文字颜色在所有玻璃面上的最低对比度，和出现在哪里 */
function worst(vars, token, text, tint) {
	let found = { ratio: Number.POSITIVE_INFINITY, where: "" };
	for (const glassToken of ["--glass", "--glass-nav", "--glass-strong"]) {
		for (const surface of surfaces(vars, glassToken)) {
			const ground = tint ? over(color(vars[tint], vars), surface.color) : surface.color;
			const ratio = contrast(color(vars[text], vars), ground);
			if (ratio < found.ratio) found = { ratio, where: surface.name };
		}
	}
	return found;
}

for (const [mode, vars] of [
	["浅色", LIGHT],
	["深色", DARK],
]) {
	test(`${mode}：正文、说明文字、链接在玻璃上的对比度不低于 4.5:1（不管底下压的是渐变里的哪个颜色）`, () => {
		for (const token of ["--text", "--muted", "--link"]) {
			const { ratio, where } = worst(vars, token, token);
			assert.ok(ratio >= 4.5, `${token} 在「${where}」上只有 ${ratio.toFixed(2)}:1`);
		}
	});

	test(`${mode}：占位文字、箭头这类次要的东西不低于 3:1`, () => {
		const { ratio, where } = worst(vars, "--faint", "--faint");
		assert.ok(ratio >= 3, `--faint 在「${where}」上只有 ${ratio.toFixed(2)}:1`);
	});

	test(`${mode}：状态文字（成功 / 失败 / 警告）压在各自的淡底色上不低于 4.5:1`, () => {
		for (const tone of ["good", "bad", "warn"]) {
			const { ratio, where } = worst(vars, `--${tone}`, `--${tone}`, `--${tone}-bg`);
			assert.ok(ratio >= 4.5, `--${tone} 在「${where}」上只有 ${ratio.toFixed(2)}:1`);
		}
	});
}

test("主按钮：白字压在渐变的两端都不低于 4.5:1", () => {
	for (const mode of [LIGHT, DARK]) {
		for (const token of ["--accent-top", "--accent-bot"]) {
			const ratio = contrast(color(mode["--on-accent"], mode), color(mode[token], mode));
			assert.ok(ratio >= 4.5, `${token} 只有 ${ratio.toFixed(2)}:1`);
		}
	}
});

test("玻璃的不透明度在 40% 到 90% 之间（太透字看不清，太实就不是玻璃了）", () => {
	for (const mode of [LIGHT, DARK]) {
		for (const token of ["--a-card", "--a-nav", "--a-strong"]) {
			const alpha = Number(mode[token]);
			assert.ok(alpha >= 0.4 && alpha <= 0.9, `${token} 是 ${alpha}`);
		}
	}
});

test("每一处 backdrop-filter 都有带 -webkit- 前缀的一份（iOS Safari 靠它）", () => {
	const plain = STYLE.match(/(?<![-\w])backdrop-filter:/g) ?? [];
	const prefixed = STYLE.match(/-webkit-backdrop-filter:/g) ?? [];
	assert.ok(prefixed.length >= 3);
	assert.equal(plain.length, prefixed.length);
});

test("亮边是用遮罩挖出来的一圈：新旧两种写法都有（旧的 Safari 认 -webkit-mask-composite:xor）", () => {
	const rule = STYLE.split("\n").find(line => line.includes("mask-composite:exclude")) ?? "";
	assert.ok(rule.includes("-webkit-mask-composite:xor"));
	const selectors = rule.slice(0, rule.indexOf("{")).split(",");
	for (const name of [".card", ".tabs", ".savebar", ".sheet", ".dialog", ".notice"]) assert.ok(selectors.includes(`${name}::before`), `${name} 没有亮边`);
});

test("系统或浏览器不给透明效果时退回接近不透明：不支持背景模糊、降低透明度、提高对比度、强制颜色；减少动态效果时不播动画", () => {
	assert.ok(STYLE.includes("@supports not ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px)))"));
	const reduced = STYLE.slice(STYLE.indexOf("@media (prefers-reduced-transparency:reduce)"));
	assert.match(reduced.slice(0, reduced.indexOf("\n")), /--a-card:1;--a-nav:1;--a-strong:1.*backdrop-filter:none/);
	assert.ok(STYLE.includes("@media (prefers-contrast:more)"));
	assert.ok(STYLE.includes("@media (forced-colors:active)"));
	assert.match(STYLE, /@media \(prefers-reduced-motion:reduce\)\{\*\{transition:none!important;animation:none!important\}\}/);
});

test("手指够得着：按钮和输入框 44px 高，小按钮、文字按钮、开关都向外多留了点可点的范围", () => {
	assert.match(STYLE, /\n\.btn\{[^}]*height:44px/);
	assert.match(STYLE, /\n\.row input\[type=text\],\.search\{[^}]*height:44px/);
	assert.match(STYLE, /\.btn\.small::after,\.link::after\{[^}]*inset:-6px/);
	assert.match(STYLE, /\n\.switch::after\{[^}]*inset:-6px/);
});

test("弹层不用 opacity 做渐显（会让里面的玻璃看不到底下的页面，动画一结束又突然变模糊）：遮罩淡入改的是背景色", () => {
	assert.match(STYLE, /@keyframes dim\{from\{background-color:transparent\}\}/);
	const mask = STYLE.slice(STYLE.indexOf("\n.mask{"), STYLE.indexOf("\n.mask.bottom"));
	assert.ok(!mask.includes("opacity"));
});

const minimalBlock = (from = 0) => {
	const open = STYLE.indexOf("html.theme-minimal{", from) + "html.theme-minimal".length;
	return STYLE.slice(open + 1, STYLE.indexOf("}", open));
};

const MINIMAL_LIGHT = { ...LIGHT, ...variables(minimalBlock()) };
const MINIMAL_DARK = { ...DARK, ...MINIMAL_LIGHT, ...variables(minimalBlock(STYLE.indexOf("@media (prefers-color-scheme:dark){html.theme-minimal{"))) };

for (const [mode, vars] of [
	["简约浅色", MINIMAL_LIGHT],
	["简约深色", MINIMAL_DARK],
]) {
	test(`${mode}：正文、说明文字、链接、占位文字、状态标签与主按钮的对比度均满足 WCAG 标准`, () => {
		const bg = color(vars["--bg"], vars);
		const surfaces = ["--bg", "--glass", "--glass-nav", "--glass-strong", "--field"].map(token => ({ token, color: over(color(vars[token], vars), bg) }));
		for (const surface of surfaces) {
			for (const token of ["--text", "--muted", "--link"]) {
				const ratio = contrast(color(vars[token], vars), surface.color);
				assert.ok(ratio >= 4.5, `${mode} ${token} 在 ${surface.token} 上只有 ${ratio.toFixed(2)}:1`);
			}
			const faintRatio = contrast(color(vars["--faint"], vars), surface.color);
			assert.ok(faintRatio >= 3, `${mode} --faint 在 ${surface.token} 上只有 ${faintRatio.toFixed(2)}:1`);
		}
		for (const tone of ["good", "bad", "warn"]) {
			const ground = over(color(vars[`--${tone}-bg`], vars), over(color(vars["--glass"], vars), bg));
			const ratio = contrast(color(vars[`--${tone}`], vars), ground);
			assert.ok(ratio >= 4.5, `${mode} --${tone} 只有 ${ratio.toFixed(2)}:1`);
		}
		for (const token of ["--accent-top", "--accent-bot"]) {
			const ratio = contrast(color(vars["--on-accent"], vars), color(vars[token], vars));
			assert.ok(ratio >= 4.5, `${mode} ${token} 主按钮对比度只有 ${ratio.toFixed(2)}:1`);
		}
	});
}

