import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { FAVICON_DARK, FAVICON_LIGHT } from "../src/web-icon.mjs";
import { renderPanelPage } from "../src/web-page.mjs";
import { runPage } from "./fake-dom.mjs";
import { createGlassEnv, fakeGlass } from "./glass-env.mjs";
import { openPanel } from "./panel-harness.mjs";

const GROK = { Provider: "grok", GrokKey: "xai-abcdefghijkl" };
const LOOK = "外观";

async function openLook(options = {}) {
	const glass = options.glass ?? fakeGlass();
	const panel = await openPanel({ args: GROK, glass });
	panel.go("设置");
	return { panel, glass };
}

test("页面上没有主题脚本：设置页不显示「外观」，其余卡片照旧", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("设置");
	assert.deepEqual(panel.titles(), ["通用", "维护", "关于"]);
	assert.equal(panel.app.findAll(element => element.hasClass("slot")).length, 3);
});

test("设置页第一张卡片是「外观」：支持在「高斯模糊」与「简约」之间切换，无恢复默认按钮，不进入保存栏", async () => {
	const { panel, glass } = await openLook();
	assert.deepEqual(panel.titles(), [LOOK, "通用", "维护", "关于"]);
	assert.deepEqual(panel.labels(LOOK), ["主题"]);
	assert.equal(panel.cardButton(LOOK, "高斯模糊").getAttribute("aria-pressed"), "true");
	assert.equal(panel.cardButton(LOOK, "简约").getAttribute("aria-pressed"), "false");
	assert.equal(panel.hasButton("恢复默认"), false);
	assert.match(panel.section(LOOK).querySelector(".foot").textContent, /高斯模糊/);

	panel.cardButton(LOOK, "简约").click();
	assert.deepEqual(glass.calls, [["set", { theme: "minimal" }]]);
	assert.equal(panel.cardButton(LOOK, "简约").getAttribute("aria-pressed"), "true");
	assert.equal(panel.cardButton(LOOK, "高斯模糊").getAttribute("aria-pressed"), "false");
	assert.equal(panel.barShown(), false);
	assert.match(panel.section(LOOK).querySelector(".foot").textContent, /纯色分组卡片/);

	panel.cardButton(LOOK, "高斯模糊").click();
	assert.deepEqual(glass.calls.at(-1), ["set", { theme: "glass" }]);
	assert.equal(panel.cardButton(LOOK, "高斯模糊").getAttribute("aria-pressed"), "true");
});

test("概览页单色扁平矢量图标与双模式品牌标志：首卡按所选服务商或中转模型名自动切换（Gemini / ChatGPT / Claude / Grok / DeepSeek / 通用），接管状态四项使用单色矢量剪影", async () => {
	const html = renderPanelPage({ token: "a1b2c3d4e5f60718293a4b5c6d7e8f90", nonce: "0123456789abcdef0123456789abcdef" });
	const clientScript = [...html.matchAll(/<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/g)][1][1];

	const mountWithIcons = async args =>
		openPanel({
			args,
			runner: env => {
				env.document.querySelector = selector => {
					if (selector === 'link[rel="icon"][media*="light"]') return { getAttribute: () => FAVICON_LIGHT };
					if (selector === 'link[rel="icon"][media*="dark"]') return { getAttribute: () => FAVICON_DARK };
					return null;
				};
				runPage(clientScript, env);
			},
		});

	const cases = [
		[{ Provider: "gemini", GeminiKey: "k" }, "gemini"],
		[{ Provider: "openai", OpenAIKey: "k" }, "openai"],
		[{ Provider: "claude", ClaudeKey: "k" }, "claude"],
		[{ Provider: "grok", GrokKey: "k" }, "grok"],
		[{ Provider: "deepseek", DeepSeekKey: "k" }, "deepseek"],
		[{ Provider: "relay", RelayURL: "https://example.com/v1", RelayModel: "qwen-max" }, "generic"],
		[{ Provider: "relay", RelayURL: "https://openrouter.ai/api/v1", RelayModel: "anthropic/claude-sonnet-5-5" }, "claude"],
	];

	for (const [args, expectedKey] of cases) {
		const panel = await mountWithIcons(args);
		const heroChip = panel.hero().querySelector(".chip");
		assert.equal(heroChip.getAttribute("data-model"), expectedKey);
		assert.ok(heroChip.querySelector("svg"), `${expectedKey} 应渲染单色 SVG 矢量图标`);
	}

	const panel = await mountWithIcons(GROK);
	const brandPic = panel.app.querySelector(".brand").querySelector("picture");
	assert.equal(brandPic.querySelector("source").getAttribute("srcset"), FAVICON_DARK);
	assert.equal(brandPic.querySelector("img").getAttribute("src"), FAVICON_LIGHT);

	const takeoverChips = panel.section("接管状态").findAll(el => el.hasClass("chip"));
	assert.equal(takeoverChips.length, 4);
	for (const [index, key] of ["eye", "pen", "message", "user"].entries()) {
		assert.equal(takeoverChips[index].getAttribute("data-icon"), key);
		assert.ok(takeoverChips[index].querySelector("svg"), `${key} 单色矢量接管图标`);
	}
});

test("假的 siriGlass 和真的一样：默认外观和公开方法完全一致", () => {
	const env = createGlassEnv();
	env.boot();
	const real = env.api();
	const stub = fakeGlass();
	const plain = value => JSON.parse(JSON.stringify(value));
	assert.deepEqual(plain(stub.defaults()), plain(real.defaults()));
	assert.deepEqual(plain(stub.look()), plain(real.look()));
	assert.deepEqual(Object.keys(stub).filter(key => typeof stub[key] === "function").sort(), Object.keys(real).sort());
	surge.reset();
});
