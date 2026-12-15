import assert from "node:assert/strict";
import { surge } from "./surge-global.mjs";
import { ApiError, handleApi } from "../src/web-api.mjs";
import { client } from "../src/web-client.mjs";
import { argString } from "./helpers.mjs";
import { createDocument, runClient } from "./fake-dom.mjs";

/**
 * 网页端程序的测试台：假浏览器（test/fake-dom.mjs）+ 真正的后端接口（handleApi）。
 * 程序在隔离的沙盒里运行，和浏览器一样只能用 document / fetch / 定时器。
 *
 * 面板一次只画当前这一页的卡片，所以按卡片标题找东西时，找不到就会依次点各个页面的标签去找
 * （和用户翻页一样，不影响草稿）。
 */

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * 打开一个设置面板，等它加载完。
 * @param {{args?:object,app?:string,seed?:()=>void,runner?:(env:object)=>void,transport?:(action:string,init:object)=>Promise<{status:number,json:()=>Promise<object>}>,glass?:object}} [options] glass 是页面上的 siriGlass（fakeGlass），不给就是没有这个脚本；args 是模块参数；app 是运行在哪个代理工具里（不给就是 Surge）；seed 在面板打开之前运行，用来先往 Surge 的存储里放些数据（请求记录之类）；runner 可以换成别的方式运行程序（比如运行打包后的页面脚本）；transport 可以换成别的方式把请求送到后端（比如送给打包后的面板脚本）
 * @returns {Promise<object>} 面板：能查找元素、模拟点击和输入、看发出过哪些请求
 */
export async function openPanel({ args = {}, app: tool, seed, runner, transport, glass } = {}) {
	surge.reset();
	globalThis.$argument = argString(args);
	seed?.();
	const document = createDocument();
	const calls = [];
	const net = { pending: 0, expired: false, offline: false };

	const fetch = async (url, init) => {
		net.pending++;
		try {
			const action = url.replace(/^api\//, "");
			calls.push(JSON.parse(JSON.stringify({ action, url, body: JSON.parse(init.body), headers: init.headers, method: init.method, credentials: init.credentials })));
			if (net.offline) throw new TypeError("Failed to fetch");
			if (net.expired) return { status: 401, json: async () => ({ ok: false, error: "链接已过期，请回到设置里重新打开。" }) };
			return await (transport ?? direct)(action, init);
		} finally {
			net.pending--;
		}
	};

	/** 默认直接调用后端接口，不经过路由和令牌检查 */
	const direct = async (action, init) => {
		try {
			const data = await handleApi(action, init.body);
			return { status: 200, json: async () => JSON.parse(JSON.stringify(data)) };
		} catch (error) {
			if (!(error instanceof ApiError)) throw error;
			return { status: error.status, json: async () => ({ ok: false, error: error.message }) };
		}
	};

	const env = { token: "abc123", app: tool, document, fetch, globals: glass ? { siriGlass: glass } : {} };
	(runner ?? (environment => runClient(client, environment)))(env);

	const { app, layer } = document.containers;
	const isButton = text => element => element.tagName === "BUTTON" && element.textContent === text;
	const everything = predicate => [...app.findAll(predicate), ...layer.findAll(predicate)];
	const tabs = () => app.findAll(element => element.tagName === "BUTTON" && element.hasClass("tab"));
	const cards = () => app.findAll(element => element.tagName === "SECTION" && element.hasClass("card"));
	const cardOf = title => cards().find(card => card.querySelector("h2")?.textContent === title);
	const pick = (node, selector) => node.querySelector(selector)?.textContent ?? "";

	const panel = {
		app,
		layer,
		calls,
		net,
		/** 等所有进行中的请求和随后的界面更新都做完 */
		async settle() {
			for (let round = 0; round < 6; round++) {
				await sleep(1);
				while (net.pending) await sleep(5);
			}
		},

		// ---- 页面和卡片 ----
		/** 导航里的全部标签 */
		tabNames: () => tabs().map(tab => tab.textContent),
		/** 现在在哪一页（导航里高亮的那个标签） */
		page: () => tabs().find(tab => tab.getAttribute("aria-current") === "page")?.textContent ?? "",
		/** 点导航里的标签换页 */
		go(label) {
			const tab = tabs().find(item => item.textContent === label);
			assert.ok(tab, `没有「${label}」这一页`);
			tab.click();
		},
		/** 现在这一页上的卡片标题 */
		titles: () => app.findAll(element => element.tagName === "H2").map(element => element.textContent),
		/** 标题为 title 的卡片；不在当前页就翻页去找 */
		section(title) {
			let found = cardOf(title);
			for (const tab of found ? [] : tabs()) {
				tab.click();
				found = cardOf(title);
				if (found) break;
			}
			assert.ok(found, `找不到卡片「${title}」`);
			return found;
		},
		/** 卡片里标签为 label 的那一行 */
		row(title, label) {
			const found = panel.section(title).findAll(element => element.hasClass("row") && element.querySelector(".label")?.textContent === label)[0];
			assert.ok(found, `卡片「${title}」里没有「${label}」这一行`);
			return found;
		},
		hasRow: (title, label) => panel.section(title).findAll(element => element.hasClass("row") && element.querySelector(".label")?.textContent === label).length > 0,
		labels: title => panel.section(title).findAll(element => element.hasClass("label")).map(element => element.textContent),
		/** 一行里的输入框（input 或 textarea） */
		input: (title, label) => panel.row(title, label).findAll(element => element.tagName === "INPUT" || element.tagName === "TEXTAREA")[0],
		/** 卡片里第一个多行输入框 */
		area: title => panel.section(title).findAll(element => element.tagName === "TEXTAREA")[0],
		/** 卡片里带小标题的那种多行输入框（自定义服务商的额外请求头、额外请求体参数） */
		areaOf(title, sublabel) {
			const block = panel.section(title).findAll(element => element.hasClass("row") && element.querySelector(".sublabel")?.textContent === sublabel)[0];
			assert.ok(block, `卡片「${title}」里没有「${sublabel}」这个输入框`);
			return block.querySelector("textarea");
		},
		select: (title, label) => panel.row(title, label).querySelector("select"),
		/** 一行右边的文字 */
		value: (title, label) => panel.row(title, label).querySelector(".value").textContent,
		/** 概览页没有标题的那张卡片（顶部的服务商卡） */
		hero: () => {
			if (panel.page() !== "概览") panel.go("概览");
			return cards().find(card => card.querySelector(".hero"));
		},
		/** 概览页顶部那张卡片里，标签为 label 的那一行右边的文字 */
		heroValue(label) {
			const found = panel.hero().findAll(element => element.hasClass("row") && element.querySelector(".label")?.textContent === label)[0];
			assert.ok(found, `顶部的卡片里没有「${label}」这一行`);
			return found.querySelector(".value").textContent;
		},
		hasHeroRow: label => panel.hero().findAll(element => element.hasClass("row") && element.querySelector(".label")?.textContent === label).length > 0,
		/** 概览页「数据」里的四块：名称 → { value, note, meter } */
		tiles() {
			const found = {};
			for (const tile of panel.section("数据").findAll(element => element.hasClass("tile"))) {
				found[pick(tile, ".k")] = { value: pick(tile, ".v"), note: pick(tile, ".s"), meter: tile.querySelector("svg") };
			}
			return found;
		},
		/** 概览页「最近请求」里的每一条 */
		log: () =>
			panel
				.section("最近请求")
				.findAll(element => element.hasClass("log"))
				.map(entry => ({ title: pick(entry, ".l1"), detail: pick(entry, ".l2"), error: pick(entry, ".err"), badge: pick(entry, ".badge"), tone: entry.querySelector(".badge").className.replace("badge", "").trim() })),
		/** 右上角的状态 */
		pill: () => ({ text: pick(app, ".pill"), tone: app.querySelector(".pill").className.replace("pill", "").trim() }),

		// ---- 提示词（折叠的卡片）----
		/** 展开一份提示词（已经展开就不动） */
		expand(title) {
			const head = panel.section(title).querySelector(".card-head");
			if (head.getAttribute("aria-expanded") === "false") head.click();
			return panel.section(title);
		},

		// ---- 接管（开关）----
		switchOf: name => everything(element => element.tagName === "BUTTON" && element.getAttribute("role") === "switch" && element.getAttribute("aria-label") === name)[0],
		/** 先翻到接管页，点一下这一项的开关 */
		toggle(name) {
			panel.section(name);
			panel.switchOf(name).click();
		},
		isOn: name => {
			panel.section(name);
			return panel.switchOf(name).getAttribute("aria-checked") === "true";
		},
		/** 接管卡片里被高亮的那一句说明 */
		activeNote: name => panel.section(name).findAll(element => element.hasClass("state") && element.hasClass("active")).map(element => element.textContent),

		// ---- 按钮、保存栏、提示、弹层 ----
		/** 卡片里的按钮（几张卡片都有同名按钮时用它） */
		cardButton(title, text) {
			const found = panel.section(title).findAll(isButton(text))[0];
			assert.ok(found, `卡片「${title}」里没有按钮「${text}」`);
			return found;
		},
		button(text, index = 0) {
			const found = everything(isButton(text))[index];
			assert.ok(found, `找不到按钮「${text}」`);
			return found;
		},
		hasButton: text => everything(isButton(text)).length > 0,
		bar: () => layer.querySelector(".savebar"),
		barShown: () => layer.querySelector(".savebar").hasClass("show"),
		barCount: () => layer.querySelector(".savebar").querySelector(".count").textContent,
		toast: () => layer.querySelector(".toast"),
		/** 选择模型的弹层 */
		sheet: () => layer.querySelector(".sheet-mask"),
		/** 弹层里能点的模型名 */
		sheetItems: () => (layer.querySelector(".sheet-mask")?.findAll(element => element.hasClass("pick")) ?? []).map(element => element.textContent),
		/** 添加服务商的模板列表：每一行的名字和说明 */
		templateItems: () => (layer.querySelector(".sheet-mask")?.findAll(element => element.hasClass("tpl")) ?? []).map(element => [element.querySelector(".l1").textContent, element.querySelector(".l2").textContent]),
		/** 点模板列表里的一项 */
		pickTemplate(name) {
			const found = layer.querySelector(".sheet-mask")?.findAll(element => element.hasClass("tpl") && element.querySelector(".l1").textContent === name)[0];
			assert.ok(found, `模板列表里没有「${name}」`);
			found.click();
		},
		/** 确认框 */
		dialog: () => layer.querySelector(".dialog"),
		/** 点确认框里的按钮（「取消」或确认键的名字） */
		answer(text) {
			const found = panel.dialog()?.findAll(isButton(text))[0];
			assert.ok(found, `确认框里没有按钮「${text}」`);
			found.click();
		},

		// ---- 模拟用户操作 ----
		/** 模拟用户在输入框里输入 */
		type(input, text) {
			input.value = text;
			input.dispatch("input");
		},
		/** 模拟用户在下拉选择里选了一项 */
		choose(select, value) {
			select.value = value;
			select.dispatch("change");
		},
		/** 整个页面（包括弹层）的内容，连同属性和输入框里的值，用来检查有没有不该出现的东西 */
		dump() {
			const serialize = node => (node.nodeType === 3 ? node.data : { tag: node.tagName, attrs: node.attrs, value: node.rawValue, children: node.children.map(serialize) });
			return JSON.stringify([serialize(app), serialize(layer)]);
		},
		/** 页面上有没有这种标签的元素（用来确认外面来的文字没有被当成网页代码） */
		count: tag => everything(element => element.tagName === tag.toUpperCase()).length,
	};
	await panel.settle();
	return panel;
}
