import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { createGlassEnv, fakeGlass } from "./glass-env.mjs";
import { openPanel } from "./panel-harness.mjs";

// 设置页的「外观」卡片：用假的 siriGlass；页面上没有玻璃脚本就不显示这张卡片

const GROK = { Provider: "grok", GrokKey: "xai-abcdefghijkl" };
const LOOK = "外观";
const SLIDERS = ["深度", "弯曲度", "色散", "缩放", "磨砂"];

async function openLook(options = {}) {
	const glass = options.glass ?? fakeGlass();
	const panel = await openPanel({ args: GROK, glass });
	panel.go("设置");
	return { panel, glass };
}

test("页面上没有玻璃折射脚本：设置页不显示「外观」，其余卡片照旧", async () => {
	const panel = await openPanel({ args: GROK });
	panel.go("设置");
	assert.deepEqual(panel.titles(), ["通用", "维护", "关于"]);
	assert.equal(panel.app.findAll(element => element.hasClass("slot")).length, 3, "不画的卡片也不留一个空的位置（会多出一截间距）");
});

test("设置页的第一张卡片是「外观」：两个开关、五条滑杆（深度、弯曲度、色散、缩放、磨砂）和「恢复默认」", async () => {
	const { panel } = await openLook();
	assert.deepEqual(panel.titles(), [LOOK, "通用", "维护", "关于"]);
	assert.deepEqual(panel.labels(LOOK), ["玻璃折射", "动态背景", ...SLIDERS]);
	assert.equal(panel.switchOf("玻璃折射").getAttribute("aria-checked"), "true");
	assert.equal(panel.switchOf("动态背景").getAttribute("aria-checked"), "true");
	assert.equal(panel.hasButton("恢复默认"), true);
	assert.match(panel.section(LOOK).querySelector(".foot").textContent, /这些只改外观，存在这台手机的浏览器里。/);

	const expected = { 深度: ["0", "1", "0.01", "0.55"], 弯曲度: ["0", "3", "0.05", "1.70"], 色散: ["0", "3", "0.05", "1.40"], 缩放: ["1", "1.6", "0.01", "1.00"], 磨砂: ["0", "1", "0.01", "0.55"] };
	for (const name of SLIDERS) {
		const input = panel.input(LOOK, name);
		assert.equal(input.getAttribute("type"), "range", name);
		assert.deepEqual([input.getAttribute("min"), input.getAttribute("max"), input.getAttribute("step"), panel.value(LOOK, name)], expected[name], name);
		assert.equal(input.getAttribute("aria-label"), name);
		assert.equal(input.disabled, false);
	}
});

test("拖滑杆：马上改外观，右边的数字跟着变；不重画整张卡片（重画会把拖到一半的滑杆弄断），也不算「未保存的修改」", async () => {
	const { panel, glass } = await openLook();
	const slider = panel.input(LOOK, "深度");
	panel.type(slider, "0.8");
	assert.deepEqual(glass.calls, [["set", { depth: 0.8 }]]);
	assert.equal(panel.value(LOOK, "深度"), "0.80");
	assert.equal(panel.input(LOOK, "深度"), slider, "还是同一个滑杆");
	panel.type(panel.input(LOOK, "磨砂"), "0.2");
	panel.type(panel.input(LOOK, "缩放"), "1.35");
	assert.deepEqual(glass.calls.slice(1), [["set", { frost: 0.2 }], ["set", { zoom: 1.35 }]]);
	assert.equal(panel.value(LOOK, "缩放"), "1.35");
	assert.equal(panel.barShown(), false, "外观不进保存栏");
	assert.equal(
		panel.calls.some(call => call.action === "save"),
		false,
	);
});

test("关掉「玻璃折射」：五条滑杆变灰（它们只在玻璃折射打开时有用），再打开又能拖；开关本身和「动态背景」不受影响", async () => {
	const { panel, glass } = await openLook();
	panel.switchOf("玻璃折射").click();
	assert.deepEqual(glass.calls, [["set", { on: false }]]);
	assert.equal(panel.switchOf("玻璃折射").getAttribute("aria-checked"), "false");
	assert.equal(panel.switchOf("动态背景").getAttribute("aria-checked"), "true");
	for (const name of SLIDERS) assert.equal(panel.input(LOOK, name).disabled, true, name);
	assert.equal(panel.titles()[0], LOOK);

	panel.switchOf("玻璃折射").click();
	assert.deepEqual(glass.calls.at(-1), ["set", { on: true }]);
	for (const name of SLIDERS) assert.equal(panel.input(LOOK, name).disabled, false, name);
});

test("「动态背景」开关：只管背景会不会飘，滑杆照样能拖", async () => {
	const { panel, glass } = await openLook();
	panel.switchOf("动态背景").click();
	assert.deepEqual(glass.calls, [["set", { motion: false }]]);
	assert.equal(panel.switchOf("动态背景").getAttribute("aria-checked"), "false");
	for (const name of SLIDERS) assert.equal(panel.input(LOOK, name).disabled, false, name);
});

test("「恢复默认」：交给脚本恢复，卡片按默认值重画（滑杆位置、数字、开关）", async () => {
	const { panel, glass } = await openLook({ glass: fakeGlass({ look: { on: false, motion: false, depth: 0.9, bend: 2.5 } }) });
	assert.equal(panel.value(LOOK, "深度"), "0.90");
	assert.equal(panel.switchOf("玻璃折射").getAttribute("aria-checked"), "false");
	panel.button("恢复默认").click();
	assert.deepEqual(glass.calls, [["reset"]]);
	assert.equal(panel.value(LOOK, "深度"), "0.55");
	assert.equal(panel.value(LOOK, "弯曲度"), "1.70");
	assert.equal(panel.input(LOOK, "深度").value, "0.55");
	assert.equal(panel.switchOf("玻璃折射").getAttribute("aria-checked"), "true");
	assert.equal(panel.input(LOOK, "深度").disabled, false);
});

test("玻璃折射用不了（浏览器没有 WebGL、编译不过、画得太慢……）：卡片只剩一句说明（有原因就再写一行原因，出问题时好对着查），没有开关和滑杆", async () => {
	const { panel } = await openLook({ glass: fakeGlass({ supported: false, reason: "ERROR: 0:12: 'highp' : unsupported" }) });
	assert.deepEqual(panel.titles(), [LOOK, "通用", "维护", "关于"]);
	assert.deepEqual(panel.labels(LOOK), []);
	assert.equal(panel.section(LOOK).querySelector(".foot").textContent, "玻璃折射用不了，现在用的是普通毛玻璃。\n原因：ERROR: 0:12: 'highp' : unsupported");
	assert.equal(panel.hasButton("恢复默认"), false);

	const quiet = await openLook({ glass: fakeGlass({ supported: false, reason: "" }) });
	assert.equal(quiet.panel.section(LOOK).querySelector(".foot").textContent, "玻璃折射用不了，现在用的是普通毛玻璃。");
});

test("画着画着不能画了（画布被系统收回之类）：设置页上的卡片马上换成那句说明；在别的页面时，翻到设置页看到的也是说明", async () => {
	const { panel, glass } = await openLook();
	assert.equal(panel.labels(LOOK).length, 7);
	glass.breakDown();
	assert.deepEqual(panel.labels(LOOK), []);
	assert.match(panel.section(LOOK).querySelector(".foot").textContent, /玻璃折射用不了/);
	assert.match(panel.section(LOOK).querySelector(".foot").textContent, /原因：画布一直被系统收回/);

	const other = fakeGlass();
	const second = await openPanel({ args: GROK, glass: other });
	other.breakDown();
	second.go("设置");
	assert.deepEqual(second.labels(LOOK), []);
});

test("假的 siriGlass 和真的一样：默认外观、可调范围都对得上（免得测试里的假接口悄悄走样）", () => {
	const env = createGlassEnv();
	env.boot();
	const real = env.api();
	const stub = fakeGlass();
	const plain = value => JSON.parse(JSON.stringify(value));
	assert.deepEqual(plain(stub.defaults()), plain(real.defaults()));
	assert.deepEqual(plain(stub.ranges()), plain(real.ranges()));
	assert.deepEqual(plain(stub.look()), plain(real.look()));
	assert.deepEqual(Object.keys(stub).filter(key => typeof stub[key] === "function" && key !== "breakDown").sort(), Object.keys(real).filter(key => key !== "stats").sort());
	surge.reset();
});
