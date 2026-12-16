import assert from "node:assert/strict";
import { test } from "node:test";
import { glass } from "../src/web-glass.mjs";
import { createGlassEnv } from "./glass-env.mjs";

const plain = value => JSON.parse(JSON.stringify(value));
const DEFAULTS = { theme: "glass" };
const DARK = "(prefers-color-scheme: dark)";

test("脚本是自给自足的：源码里没有会提前结束 <script> 的写法，单独放进沙盒就能运行", () => {
	const source = glass.toString();
	assert.ok(!source.includes("</script") && !source.includes("<!--"));
	const env = createGlassEnv();
	assert.doesNotThrow(() => env.boot());
	assert.equal(typeof env.api().set, "function");
});

test("默认高斯模糊主题：首屏同步主 theme-color 及浅深双标签颜色，不挂载 theme-minimal 类名", () => {
	const env = createGlassEnv();
	env.boot();
	assert.deepEqual(plain(env.api().look()), DEFAULTS);
	assert.equal(env.documentElement.classList.contains("theme-minimal"), false);
	assert.deepEqual(env.themeColors(), ["#eef2f6", "#eef2f6", "#0f131a"]);

	const darkEnv = createGlassEnv({ media: [DARK] });
	darkEnv.boot();
	assert.deepEqual(darkEnv.themeColors(), ["#0f131a", "#eef2f6", "#0f131a"]);
});

test("切换简约主题与恢复默认：实时同步 html.theme-minimal 类名、Safari theme-color 与本地存储；忽略非法值", () => {
	const env = createGlassEnv();
	env.boot();
	const api = env.api();

	api.set({ theme: "minimal" });
	assert.deepEqual(plain(api.look()), { theme: "minimal" });
	assert.equal(env.documentElement.classList.contains("theme-minimal"), true);
	assert.deepEqual(env.themeColors(), ["#f2f2f7", "#f2f2f7", "#000000"]);
	assert.deepEqual(JSON.parse(env.stored.get("siri-llm-look")), { theme: "minimal" });

	api.set({ theme: "neon" });
	assert.equal(api.look().theme, "minimal");

	for (const garbage of ["{不是 JSON", "[1,2]", "5", "null", '"字符串"']) {
		const other = createGlassEnv({ saved: garbage });
		other.boot();
		assert.deepEqual(plain(other.api().look()), DEFAULTS, garbage);
	}

	api.reset();
	assert.deepEqual(plain(api.look()), DEFAULTS);
	assert.equal(env.documentElement.classList.contains("theme-minimal"), false);
	assert.deepEqual(env.themeColors(), ["#eef2f6", "#eef2f6", "#0f131a"]);
	assert.equal(env.stored.has("siri-llm-look"), false);
});

test("Safari 顶栏滚动衔接与深浅色变化通知：页面在顶部时不加分割线类名，向下滚动后加上 scrolled，切换深色时主 theme-color 同步更新", () => {
	const env = createGlassEnv({ saved: { theme: "glass" } });
	env.boot();
	assert.equal(env.documentElement.classList.contains("scrolled"), false);

	env.scroll(20);
	assert.equal(env.documentElement.classList.contains("scrolled"), true);
	env.scroll(0);
	assert.equal(env.documentElement.classList.contains("scrolled"), false);

	let notified = 0;
	const stop = env.api().subscribe(() => notified++);
	env.media.add(DARK);
	for (const item of env.schemeListeners) if (item.query === DARK) item.listener({});
	assert.equal(notified, 1);
	assert.deepEqual(env.themeColors(), ["#0f131a", "#eef2f6", "#0f131a"]);
	stop();
	env.api().set({ theme: "minimal" });
	assert.equal(notified, 1);
});
