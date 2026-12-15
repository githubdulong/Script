import assert from "node:assert/strict";
import { test } from "node:test";
import { glass } from "../src/web-glass.mjs";
import { createGlassEnv } from "./glass-env.mjs";

// 玻璃折射脚本在假浏览器里的行为（着色器本身在显卡上跑，这里管不到）

// 沙盒里的对象原型不同，先转成普通对象再比较
const plain = value => JSON.parse(JSON.stringify(value));
const DEFAULTS = { on: true, motion: true, depth: 0.55, bend: 1.7, dispersion: 1.4, zoom: 1, frost: 0.55 };
const DARK = "(prefers-color-scheme: dark)";
const CALM = "(prefers-reduced-motion: reduce)";

// 有 cards 就先放几块玻璃并走一帧
function start(options = {}, cards = []) {
	const env = createGlassEnv(options);
	env.boot();
	const els = cards.map(([classes, box, extra]) => env.el(classes, box, extra));
	if (els.length) {
		env.mutate();
		env.frame();
	}
	return { env, api: env.api(), els };
}

const lens = env => plain(env.lastDraw("lens").values);

test("脚本是自给自足的：源码里没有会提前结束 <script> 的写法，单独放进一个空沙盒就能运行", () => {
	const source = glass.toString();
	assert.ok(!source.includes("</script") && !source.includes("<!--"));
	const env = createGlassEnv();
	assert.doesNotThrow(() => env.boot());
	assert.equal(typeof env.api().set, "function");
});

test("启动：外观取默认值；背景画布放在页面最前面，每块大玻璃里放一块画布，画完第一次才去掉普通毛玻璃的模糊", () => {
	const env = createGlassEnv();
	env.boot();
	assert.deepEqual(plain(env.api().look()), DEFAULTS);
	assert.equal(env.backdrop()?.id, "glass-bg");
	assert.equal(env.backdrop().attrs["aria-hidden"], "true");
	assert.equal(env.body.children[0], env.backdrop(), "放在最前面，盖在样式表的静态背景上");
	assert.equal(env.contexts.length, 2, "一块画背景，一块共用的画玻璃");
	assert.equal(env.api().supported(), true);

	const card = env.el("card", [16, 100, 358, 300]);
	const tabs = env.el("tabs", [12, 760, 366, 74], { radius: "32px" });
	env.mutate();
	assert.equal(env.lensCanvases().length, 0, "下一帧才放");
	env.frame();
	assert.equal(env.lensCanvases().length, 2);
	assert.deepEqual([env.backdrop().width, env.backdrop().height], [468, 1013], "背景是软的，用 0.6 倍的分辨率就够了（390×844 的 2 倍屏）");
	for (const canvas of env.lensCanvases()) {
		assert.equal(canvas.attrs["aria-hidden"], "true");
		assert.equal(canvas.parentNode.classList.contains("has-lens"), true);
	}
	assert.equal(card.children.at(-1).className, "lens", "放在最后一个子元素的位置，不改变前面那些子元素的次序");
	assert.equal(tabs.children.length, 1);
});

test("屏幕外的玻璃：不画，也不去掉普通毛玻璃的模糊", () => {
	const { env, els } = start({}, [["card", [16, 5000, 358, 300]]]);
	assert.equal(env.lensCanvases().length, 1, "画布放了");
	assert.equal(els[0].classList.contains("has-lens"), false);
	assert.equal(env.lastDraw("lens"), null);
	assert.equal(env.copies.length, 0);
});

test("给着色器的 uniform：着色器里声明的都设过，设的都声明过（改名、拼错会让效果悄悄消失）", () => {
	const { env } = start({ saved: { motion: false } }, [["card", [16, 100, 358, 300]]]);
	env.settle();
	assert.deepEqual(env.missing, []);
	assert.ok(env.draws.some(draw => draw.label === "backdrop") && env.draws.some(draw => draw.label === "lens"));
	for (const draw of env.draws) assert.deepEqual(draw.unset, [], `${draw.label} 里这些 uniform 没设过`);
});

test("滑杆对应的 uniform：深度 → 边缘宽度，弯曲度 × 边缘宽度 → 折射距离，色散、缩放、磨砂各管各的；玻璃的大小、位置、圆角照实传", () => {
	const saved = { on: true, motion: false, depth: 0.5, bend: 2, dispersion: 1, zoom: 1.2, frost: 0.5 };
	const { env } = start({ saved }, [["card", [20, 100, 350, 200]]]);
	const values = lens(env);
	assert.deepEqual(values.u_size, [350, 200]);
	assert.deepEqual(values.u_origin, [20, 100]);
	assert.deepEqual(values.u_radii, [24, 24, 24, 24]);
	assert.deepEqual(values.u_bezel, [14], "0.5 × min(28, 短边的一半)");
	assert.deepEqual(values.u_reach, [28], "弯曲度 2 × 14");
	assert.deepEqual(values.u_disp, [1]);
	assert.deepEqual(values.u_zoom, [1.2]);
	assert.deepEqual(values.u_frost, [13], "0.5 × 26 像素");
	assert.deepEqual(values.u_tint, [1, 1, 1, 0.5]);
	assert.deepEqual(values.u_dim, [0, 0, 0, 0]);
	assert.deepEqual(values.u_k, [0.5, 0.5], "每个显示像素对应的 CSS 像素：2 倍屏");
	assert.deepEqual(values.u_dev, [0, 0]);
	assert.deepEqual(values.u_dh, [400]);
});

test("边缘宽度不超过短边的一半（标签栏这种扁的玻璃）；圆角也不超过短边的一半", () => {
	const { env } = start({ saved: { on: true, motion: false, depth: 1 } }, [["tabs", [12, 760, 366, 40], { radius: "32px" }]]);
	const values = lens(env);
	assert.deepEqual(values.u_bezel, [20], "深度 1 × min(28, 40 / 2)");
	assert.deepEqual(values.u_radii, [20, 20, 20, 20]);
});

test("不同的玻璃用不同的底色：卡片 --glass，标签栏和保存栏 --glass-nav，弹层 --glass-strong；在遮罩里的还要按遮罩的颜色压暗", () => {
	const { env } = start({ saved: { on: true, motion: false } }, [
		["card", [16, 100, 358, 100]],
		["tabs", [12, 700, 366, 74]],
		["savebar show", [12, 620, 366, 52]],
		["sheet", [0, 300, 390, 540], { inMask: true }],
	]);
	const tints = env.draws.filter(draw => draw.label === "lens").map(draw => plain(draw.values));
	assert.deepEqual(
		tints.map(values => values.u_fade),
		[[0.48], [0.6], [0.6], [0.4]],
		"顶部高光渐隐到多高：卡片 48%，标签栏和保存栏 60%，弹层 40%（和样式表里各种玻璃的渐变一致）",
	);
	for (const values of tints) assert.deepEqual(values.u_sheen, [1, 1, 1, 0.4], "高光取自 --sheen");
	assert.deepEqual(
		tints.map(values => values.u_tint),
		[
			[1, 1, 1, 0.5],
			[1, 1, 1, 0.72],
			[1, 1, 1, 0.72],
			[1, 1, 1, 0.78],
		],
	);
	assert.deepEqual(tints[3].u_dim, [14 / 255, 19 / 255, 40 / 255, 0.36]);
	assert.deepEqual(tints[0].u_dim, [0, 0, 0, 0]);
});

test("颜色取自样式表的变量（前后有空格也行，十六进制三位、六位和 rgba 都认），深色模式的边缘高光更弱", () => {
	const vars = { "--bg": "  #123  ", "--g-o1a": " rgba(10, 20, 30, 0.5) ", "--glass": "rgba(24,28,48,.72)" };
	const { env } = start({ saved: { motion: false }, vars, media: [DARK] }, [["card", [16, 100, 358, 100]]]);
	const background = plain(env.lastDraw("backdrop").values);
	assert.deepEqual(background.u_base, [0x11 / 255, 0x22 / 255, 0x33 / 255]);
	assert.deepEqual(background.u_o0, [10 / 255, 20 / 255, 30 / 255, 0.5]);
	assert.deepEqual(background.u_o1, [0xc0 / 255, 0x84 / 255, 0xfc / 255, 1]);
	assert.deepEqual(background.u_k0, [139 / 255, 92 / 255, 246 / 255, 0.5]);
	const values = lens(env);
	assert.deepEqual(values.u_tint, [24 / 255, 28 / 255, 48 / 255, 0.72]);
	assert.deepEqual(values.u_rim, [0.5, 0.16, 2.5, 3.927]);

	const light = start({ saved: { motion: false } }, [["card", [16, 100, 358, 100]]]);
	assert.deepEqual(lens(light.env).u_rim, [0.95, 0.38, 2.5, 3.927]);
});

test("只画屏幕上看得见的一截：很高的卡片（上面一大段在屏幕外）只画露出来的那部分，拷贝到画布里对应的位置", () => {
	const { env } = start({ saved: { motion: false } }, [["card", [16, -1500, 358, 3000]]]);
	const draw = env.lastDraw("lens");
	const values = plain(draw.values);
	const [kx, ky] = values.u_k;
	const [dx, dy] = values.u_dev;
	const [dh] = values.u_dh;
	assert.ok(dy > 0, "不是从顶上开始画");
	assert.ok(Math.abs(dy * ky - 1404) < 2 * ky + 1, "屏幕顶上再往上 96 像素的地方");
	assert.ok(Math.abs(dh * ky - (844 + 96 + 1500 - 1404)) < 2 * ky + 1, "到屏幕底下再往下 96 像素为止");
	assert.ok(dh < env.copies.at(-1).target.height / 2, "远小于整块玻璃");
	const copy = env.copies.at(-1);
	assert.equal(copy.mode, "source-over", "不用 copy：copy 会把切片以外的整块画布清成透明，异步滚动时露出来会闪一下");
	assert.deepEqual(copy.args.slice(1), [0, draw.canvas.height - dh, draw.viewport[2], dh, dx, dy, draw.viewport[2], dh], "共用画布的下半部分是这次画的，拷到玻璃画布里同样的位置");
	assert.ok(kx > 0);
	// 单块最多约 160 万像素，所以很高的卡片分辨率比 2 倍屏低
	assert.ok(env.copies.at(-1).target.width * env.copies.at(-1).target.height <= 1.65e6);
});

test("共用画布比这块玻璃大（前面画过更大的玻璃）时：拷的是共用画布下半部分的这一截（WebGL 的原点在左下），不是从顶上拷", () => {
	const { env } = start({ saved: { motion: false } }, [
		["card", [16, 100, 358, 600]],
		["tabs", [12, 760, 366, 74], { radius: "32px" }],
	]);
	const stage = env.contexts.find(gl => gl.program.label === "lens").canvas;
	const copies = env.copies.filter(copy => copy.target.className === "lens");
	const [, small] = copies;
	assert.equal(stage.height, 1200, "大的那块撑大了共用画布");
	const [, sx, sy, sw, sh] = small.args;
	assert.deepEqual([sx, sy, sw, sh], [0, 1200 - 148, 732, 148], "小的那块在共用画布最下面的 148 行");
});

test("大小变了就重新分配画布；位置变了（滚动）只重画，不重新分配", () => {
	const { env, els } = start({ saved: { motion: false } }, [["card", [16, 100, 358, 300]]]);
	const canvas = env.lensCanvases()[0];
	assert.deepEqual([canvas.width, canvas.height], [716, 600]);
	els[0].box = [16, 40, 358, 300];
	env.fire("scroll");
	env.frame();
	assert.deepEqual(plain(lens(env).u_origin), [16, 40]);
	assert.deepEqual([canvas.width, canvas.height], [716, 600]);
	els[0].box = [16, 40, 358, 420];
	env.fire("resize");
	env.frame();
	assert.deepEqual([canvas.width, canvas.height], [716, 840]);
});

test("空闲不耗电：动态背景关着时，画完那一阵子就不再排帧；滚动一下又画", () => {
	const { env } = start({ saved: { motion: false } }, [["card", [16, 100, 358, 300]]]);
	const frames = env.settle();
	assert.ok(frames > 0 && frames < 60, `画了 ${frames} 帧`);
	assert.equal(env.raf.length, 0, "不再排帧");
	const before = env.draws.length;
	env.frame();
	assert.equal(env.draws.length, before, "没有事件就不画");
	env.fire("scroll");
	assert.equal(env.raf.length, 1);
	env.frame();
	assert.ok(env.draws.length > before);
});

test("动态背景：一直画，但每秒不超过约 30 帧，时间一帧一帧往前走；关掉后时间停住", () => {
	const { env, api } = start({}, [["card", [16, 100, 358, 300]]]);
	for (let index = 0; index < 40; index++) env.frame(16);
	const mark = env.draws.filter(draw => draw.label === "lens").length;
	for (let index = 0; index < 30; index++) env.frame(16);
	const lensDraws = env.draws.filter(draw => draw.label === "lens");
	const drawn = lensDraws.length - mark;
	assert.ok(drawn >= 14 && drawn <= 16, `30 个 16 毫秒的帧里画了 ${drawn} 次`);
	const times = lensDraws.slice(-3).map(draw => draw.values.u_time[0]);
	assert.ok(times[2] > times[1] && times[1] > times[0], "时间在往前走");
	assert.ok(Math.abs(times[2] - times[1] - 0.032) < 1e-9, "每次画前进 32 毫秒");

	api.set({ motion: false });
	env.settle();
	const frozen = lens(env).u_time[0];
	env.fire("scroll");
	env.frame();
	assert.equal(lens(env).u_time[0], frozen);
});

test("页面藏起来时不画，回到前台接着画", () => {
	const { env } = start({}, [["card", [16, 100, 358, 300]]]);
	env.setHidden(true);
	env.frame();
	env.frame();
	const before = env.draws.length;
	assert.equal(env.raf.length, 0, "藏着的时候不排帧");
	env.frame(1000);
	assert.equal(env.draws.length, before);
	env.setHidden(false);
	assert.equal(env.raf.length, 1);
	env.frame();
	assert.ok(env.draws.length > before);
	// 隔了很久回来，时间不会一下子跳很多
	const gap = env.lastDraw("lens").values.u_time[0];
	env.frame(5000);
	assert.ok(env.lastDraw("lens").values.u_time[0] - gap <= 0.1 + 1e-9);
});

test("关掉玻璃折射：画布和模糊的开关都撤掉；动态背景还开着，背景画布留着。再关动态背景，背景画布也撤掉。自己关掉时的「画布丢失」不算出问题", () => {
	const { env, api, els } = start({}, [["card", [16, 100, 358, 300]]]);
	assert.equal(els[0].classList.contains("has-lens"), true);
	api.set({ on: false });
	assert.equal(env.lensCanvases().length, 0);
	assert.equal(els[0].classList.contains("has-lens"), false);
	assert.equal(env.backdrop()?.id, "glass-bg", "动态背景还开着");
	assert.equal(api.supported(), true, "自己关掉共用画布时收到的丢失事件不是故障");
	assert.equal(env.lost.length, 1);
	api.set({ motion: false });
	assert.equal(env.backdrop(), null);
	assert.equal(api.supported(), true);
	assert.equal(env.lost.length, 2);
	assert.equal(api.stats().stage || api.stats().backdrop, false);

	api.set({ on: true });
	env.mutate();
	env.frame();
	assert.equal(env.lensCanvases().length, 1, "再打开又画回来");
	assert.equal(env.backdrop()?.id, "glass-bg", "玻璃要透出背景，背景跟着开");
});

test("外观存在本地存储里：只存用户自己设过的项；恢复默认就删；读出来的东西先整理（范围、类型），坏数据丢掉用默认值", () => {
	const { env, api } = start({ saved: { depth: 7, bend: "x", on: "yes", zoom: 0.2, frost: -3, dispersion: 2 } });
	assert.deepEqual(plain(api.look()), { ...DEFAULTS, depth: 1, zoom: 1, frost: 0, dispersion: 2 });
	for (const garbage of ["{不是 JSON", "[1,2]", "5", "null", '"字符串"']) {
		assert.deepEqual(plain(start({ saved: garbage }).api.look()), DEFAULTS, `读到 ${garbage}`);
	}

	api.set({ depth: 0.8, bend: 9 });
	assert.deepEqual(plain(api.look()), { ...DEFAULTS, depth: 0.8, bend: 3, zoom: 1, frost: 0, dispersion: 2 });
	assert.deepEqual(JSON.parse(env.stored.get("siri-llm-look")), { depth: 0.8, bend: 3, zoom: 1, frost: 0, dispersion: 2 }, "只有设过的数字项，没有 on / motion");
	api.set({ on: false });
	assert.deepEqual(JSON.parse(env.stored.get("siri-llm-look")), { depth: 0.8, bend: 3, zoom: 1, frost: 0, dispersion: 2, on: false }, "开关点过了才存");
	api.set({ on: true });
	api.set({ depth: Number.NaN, zoom: "高" });
	assert.equal(api.look().depth, 0.8, "不合法的值保留原来的");
	assert.equal(api.look().zoom, 1);
	assert.equal(JSON.parse(env.stored.get("siri-llm-look")).depth, 0.8);
	api.reset();
	assert.deepEqual(plain(api.look()), DEFAULTS);
	assert.equal(env.stored.has("siri-llm-look"), false);

	const copy = api.look();
	copy.depth = 0.01;
	assert.equal(api.look().depth, DEFAULTS.depth, "拿到的是副本");
});

test("系统要求减少动态：默认全关（不碰 WebGL）；要求提高对比度或减少透明度：玻璃折射默认关、动态背景照旧；用户自己打开的照算", () => {
	const calm = start({ media: [CALM] });
	assert.deepEqual(plain(calm.api.look()), { ...DEFAULTS, on: false, motion: false });
	assert.equal(calm.env.contexts.length, 0);
	assert.equal(calm.env.backdrop(), null);
	assert.equal(calm.api.supported(), null);
	calm.api.set({ on: true });
	assert.equal(calm.env.contexts.length, 2, "用户自己打开了");
	assert.equal(calm.api.look().on, true);

	for (const query of ["(prefers-contrast: more)", "(prefers-reduced-transparency: reduce)", "(forced-colors: active)"]) {
		const plainMode = start({ media: [query] });
		assert.equal(plainMode.api.look().on, false, query);
		assert.equal(plainMode.api.look().motion, true, query);
		assert.equal(plainMode.env.lensCanvases().length, 0, query);
	}
	assert.deepEqual(plain(start({ media: [CALM] }).api.defaults()), { ...DEFAULTS, on: false, motion: false });
	assert.deepEqual(plain(createGlassEnv() && start().api.defaults()), DEFAULTS);
});

test("浏览器拿不到 WebGL、或着色器编译不过：什么都不放，supported 是 false，页面保持样式表里的普通毛玻璃", () => {
	for (const options of [{ webgl: false }, { compileFails: true }]) {
		const { env, api } = start(options, [["card", [16, 100, 358, 300]]]);
		assert.equal(api.supported(), false);
		assert.equal(env.backdrop(), null);
		assert.equal(env.lensCanvases().length, 0);
		assert.equal(env.elements[0].classList.contains("has-lens"), false);
		assert.match(api.failure(), options.webgl === false ? /^没有 WebGL$/ : /假的编译错误/, "原因记下来了，设置页的「外观」会显示");
		// 失败以后再怎么改外观也不会再试
		api.set({ on: false });
		api.set({ on: true });
		assert.equal(env.contexts.length <= 1, true);
		assert.equal(env.lensCanvases().length, 0);
	}
});

// label：lens 是共用的画玻璃那块，backdrop 是背景
const lose = (env, label) => env.contexts.findLast(gl => gl.program.label === label).getExtension("WEBGL_lose_context").loseContext();

test("画不了的原因：能画时是空的；编译器的说明太长会截断到 200 个字", () => {
	assert.equal(start().api.failure(), "");
	assert.equal(start({ compileFails: true, compileLog: "x".repeat(500) }).api.failure(), "x".repeat(200));
	assert.equal(start({ compileFails: true, compileLog: "" }).api.failure(), "着色器编译失败", "编译器什么也没说，就用我们自己的说明");
});

test("共用画布被系统收回（切到别的 App 再回来常这样）：先撤掉，过一会儿重新建，玻璃接着画；supported 一直是 true", () => {
	const { env, api, els } = start({}, [["card", [16, 100, 358, 300]]]);
	const before = env.contexts.length;
	lose(env, "lens");
	assert.equal(env.lensCanvases().length, 0, "先撤掉");
	assert.equal(els[0].classList.contains("has-lens"), false);
	assert.equal(env.backdrop(), null);
	assert.deepEqual(env.timers.map(timer => timer.ms), [300]);
	env.runTimers();
	assert.equal(env.contexts.length, before + 2, "背景和玻璃各建了一块新的");
	env.frame();
	assert.equal(env.lensCanvases().length, 1);
	assert.equal(els[0].classList.contains("has-lens"), true);
	assert.equal(env.backdrop()?.id, "glass-bg");
	assert.equal(api.supported(), true);
});

test("背景画布被收回也一样重建", () => {
	const { env, api } = start({}, [["card", [16, 100, 358, 300]]]);
	lose(env, "backdrop");
	assert.equal(env.backdrop(), null);
	assert.equal(env.lensCanvases().length, 0);
	env.runTimers();
	env.frame();
	assert.equal(env.backdrop()?.id, "glass-bg");
	assert.equal(env.lensCanvases().length, 1);
	assert.equal(api.supported(), true);
});

test("页面在后台时被收回：不急着重建，回到前台才建", () => {
	const { env, api } = start({}, [["card", [16, 100, 358, 300]]]);
	const before = env.contexts.length;
	env.setHidden(true);
	lose(env, "lens");
	assert.deepEqual(env.timers, [], "后台不建");
	assert.equal(env.contexts.length, before);
	env.setHidden(false);
	assert.equal(env.contexts.length, before + 2, "回到前台就建");
	env.frame();
	assert.equal(env.lensCanvases().length, 1);
	assert.equal(api.supported(), true);
});

test("隔得远的几次被收回，每次都能恢复；10 秒内接二连三（超过 3 次）被收回就不折腾了：全部撤掉，supported 变成 false，订阅的人收到通知", () => {
	const { env, api } = start({}, [["card", [16, 100, 358, 300]]]);
	for (let index = 0; index < 6; index++) {
		env.now += 20000;
		lose(env, "lens");
		env.runTimers();
		env.frame();
		assert.equal(api.supported(), true, `第 ${index + 1} 次`);
		assert.equal(env.lensCanvases().length, 1);
	}

	let notified = 0;
	api.subscribe(() => notified++);
	env.now += 20000;
	for (let index = 0; index < 3; index++) {
		env.now += 2000;
		lose(env, "lens");
		env.runTimers();
		env.frame();
		assert.equal(api.supported(), true, `连着的第 ${index + 1} 次`);
	}
	env.now += 2000;
	lose(env, "lens");
	assert.equal(api.supported(), false);
	assert.equal(api.failure(), "画布一直被系统收回");
	assert.equal(notified, 1);
	assert.deepEqual(env.timers, [], "不再重建");
	assert.equal(env.lensCanvases().length, 0);
	assert.equal(env.backdrop(), null);
	env.frame();
	assert.equal(env.raf.length, 0, "不再排帧");
});

test("页面把大玻璃的子元素整个换掉（标签栏换页时就是这样）：画布被带走了，下一帧自己放回去", () => {
	const { env, els } = start({}, [["tabs", [12, 760, 366, 74], { radius: "32px" }]]);
	const canvas = env.lensCanvases()[0];
	canvas.remove();
	assert.equal(els[0].children.length, 0);
	env.mutate();
	env.frame();
	assert.equal(canvas.parentNode, els[0]);
	assert.equal(env.lensCanvases().length, 1, "还是同一块画布，没有多出来");
});

test("玻璃元素被页面拿走：画布和标记都撤掉，不再画它；新来的接上", () => {
	const { env, api, els } = start({}, [["card", [16, 100, 358, 300]]]);
	assert.equal(api.stats().lenses, 1);
	env.detach(els[0]);
	const replacement = env.el("card", [16, 100, 358, 300]);
	env.mutate();
	env.frame();
	assert.equal(api.stats().lenses, 1);
	assert.equal(els[0].classList.contains("has-lens"), false);
	assert.equal(replacement.classList.contains("has-lens"), true);
	assert.equal(env.lensCanvases().length, 1);
});

test("一直画得太慢才降画质：刚建好画布的头几帧不算，连着 8 帧超标降一档（最低一半），降到一半还是慢（连着 24 帧）就放弃，退回普通毛玻璃", () => {
	const { env, api } = start({}, [["card", [16, 100, 350, 200]]]);
	const canvas = env.lensCanvases()[0];
	assert.equal(canvas.width, 700);
	env.slow = 300;
	env.sandbox.performance.now = () => (env.now += env.slow);
	const quality = () => api.stats().quality;
	const run = count => {
		for (let index = 0; index < count; index++) env.frame();
	};
	// start() 里已画 1 帧，头 5 帧不计：再画 4 帧，之后要连着 8 帧超标才降
	run(4 + 7);
	assert.equal(quality(), 1, "超标了 7 帧，还不降");
	run(1);
	assert.equal(quality(), 0.8, "连着 8 帧");
	run(1);
	assert.ok(canvas.width <= 560, "下一帧玻璃画布的分辨率跟着降");
	run(1 + 8);
	assert.ok(Math.abs(quality() - 0.64) < 1e-9, "0.8 × 0.8");
	run(2 + 8);
	assert.ok(Math.abs(quality() - 0.512) < 1e-9, "0.8 × 0.8 × 0.8");
	run(2 + 8);
	assert.equal(quality(), 0.5, "最低一半");
	run(1);
	assert.equal(canvas.width, 350);

	// 降到底还是慢：再连着 24 帧就放弃
	run(1 + 23);
	assert.equal(api.supported(), true);
	run(1);
	assert.equal(api.supported(), false);
	assert.equal(api.failure(), "画得太慢");
	assert.equal(env.lensCanvases().length, 0);
	assert.equal(env.backdrop(), null);
});

test("降下去的画质不会自己升回去", () => {
	const { env, api } = start({}, [["card", [16, 100, 350, 200]]]);
	env.slow = 300;
	env.sandbox.performance.now = () => (env.now += env.slow);
	for (let index = 0; index < 12; index++) env.frame();
	assert.equal(api.stats().quality, 0.8);
	env.slow = 0;
	for (let index = 0; index < 60; index++) env.frame();
	assert.equal(api.stats().quality, 0.8);
});

test("偶尔一帧慢（刚重建画布、系统卡了一下）不降画质", () => {
	const { env, api } = start({}, [["card", [16, 100, 350, 200]]]);
	env.sandbox.performance.now = () => (env.now += env.slow ?? 0);
	// 一次特别慢的（300 毫秒）
	env.slow = 300;
	env.frame();
	env.slow = 0;
	for (let index = 0; index < 30; index++) env.frame();
	assert.equal(api.stats().quality, 1);
	// 隔几帧就有一次不算太慢的（100 毫秒）
	for (let round = 0; round < 10; round++) {
		env.slow = 100;
		env.frame();
		env.slow = 0;
		for (let index = 0; index < 10; index++) env.frame();
	}
	assert.equal(api.stats().quality, 1);
});

test("没有改动时保存栏是藏起来的（没有 show）：不画；显示出来（过渡一开始就醒来画）才画，并去掉毛玻璃的模糊", () => {
	const { env, els } = start({ saved: { motion: false } }, [["savebar", [12, 620, 366, 52]]]);
	assert.equal(env.lastDraw("lens"), null);
	assert.equal(els[0].classList.contains("has-lens"), false);
	els[0].classList.add("show");
	env.fire("transitionrun");
	env.frame();
	assert.ok(env.lastDraw("lens"));
	assert.equal(els[0].classList.contains("has-lens"), true);
});

test("撤掉的画布把像素也还回去（手机上画布的总内存有上限）：元素被拿走、关掉玻璃折射、关掉背景，画布都缩成 0", () => {
	const { env, api, els } = start({}, [
		["card", [16, 100, 358, 300]],
		["tabs", [12, 760, 366, 74], { radius: "32px" }],
	]);
	const [first, second] = env.lensCanvases();
	const backdrop = env.backdrop();
	const stage = env.contexts.find(gl => gl.program.label === "lens").canvas;
	assert.ok(first.width > 0 && second.width > 0 && backdrop.width > 2 && stage.width > 2);
	env.detach(els[0]);
	env.mutate();
	env.frame();
	assert.equal(first.width + first.height, 0, "元素被拿走");
	assert.ok(second.width > 0);
	api.set({ on: false });
	assert.equal(second.width + second.height, 0, "关掉玻璃折射");
	assert.equal(stage.width + stage.height, 0, "共用画布也还回去");
	assert.ok(backdrop.width > 0);
	api.set({ motion: false });
	assert.equal(backdrop.width + backdrop.height, 0, "背景也关掉");
});

test("拖过滑杆以后，系统的「减少动态效果」照样生效：没碰过的开关每次都按系统偏好算；自己点过的开关下次还是它", () => {
	const first = start();
	first.api.set({ depth: 0.7 });
	const stored = first.env.stored.get("siri-llm-look");
	assert.deepEqual(JSON.parse(stored), { depth: 0.7 });
	// 之后系统开了「减少动态效果」，再打开页面
	const later = start({ saved: stored, media: [CALM] });
	assert.deepEqual(plain(later.api.look()), { ...DEFAULTS, depth: 0.7, on: false, motion: false });
	assert.equal(later.env.contexts.length, 0, "不碰 WebGL");

	// 反过来：系统开着的时候拖了滑杆，之后关掉系统选项，玻璃不会被冻成关的
	const calm = start({ media: [CALM] });
	calm.api.set({ frost: 0.3 });
	const again = start({ saved: calm.env.stored.get("siri-llm-look") });
	assert.equal(again.api.look().on, true);
	assert.equal(again.api.look().motion, true);

	// 自己明确打开的，下次系统再要求减少动态也还是开着
	calm.api.set({ on: true });
	assert.equal(start({ saved: calm.env.stored.get("siri-llm-look"), media: [CALM] }).api.look().on, true);
});

test("回到前台：后台时排着的帧回调可能被系统丢了，先作废再重新排，循环不会停死；没丢的话也不会多排一份", () => {
	const { env } = start({}, [["card", [16, 100, 358, 300]]]);
	assert.equal(env.raf.length, 1);
	env.setHidden(true);
	env.setHidden(false);
	assert.equal(env.raf.length, 1, "旧的作废了，只剩新排的一个（不然会有两条循环一直跑）");
	assert.equal(env.cancelled, 1);

	env.raf.length = 0; // 系统把排着的回调丢了，脚本还以为它在排着
	env.setHidden(true);
	env.setHidden(false);
	assert.equal(env.raf.length, 1, "重新排了一个");
	const drawn = env.draws.length;
	env.frame();
	assert.ok(env.draws.length > drawn);
});

test("第一次画完抽一个点看看：画出来是空的（透明）或全黑，就算画不了，退回普通毛玻璃，原因写明；小得看不准的玻璃先不查", () => {
	for (const pixel of [
		[0, 0, 0, 0],
		[0, 0, 0, 255],
		[200, 200, 200, 100],
	]) {
		const { env, api, els } = start({ pixel }, [["card", [16, 100, 358, 300]]]);
		assert.equal(api.supported(), false, JSON.stringify(pixel));
		assert.equal(api.failure(), "画出来是空的或全黑");
		assert.equal(env.lensCanvases().length, 0);
		assert.equal(els[0].classList.contains("has-lens"), false);
	}

	const fine = start({}, [["card", [16, 100, 358, 300]]]);
	for (let index = 0; index < 5; index++) fine.env.frame();
	assert.equal(fine.api.supported(), true);
	assert.deepEqual(fine.env.contexts.find(gl => gl.program.label === "lens").reads, [[358, 300]], "只在第一次画完读一个点：切片的正中间");

	// 太小的玻璃（切片不到 40 个显示像素）不查；等到有够大的玻璃再查
	const small = start({ pixel: [0, 0, 0, 0] }, [["card", [16, 100, 15, 15]]]);
	assert.equal(small.api.supported(), true);
	small.env.el("card", [16, 300, 358, 300]);
	small.env.mutate();
	small.env.frame();
	assert.equal(small.api.supported(), false);
});

test("画布被收回的通知是异步到的：画之前先查一下，已经丢了的就按被收回处理（撤掉、过一会儿重建），不对它画", () => {
	const { env, api } = start({}, [["card", [16, 100, 358, 300]]]);
	const stage = env.contexts.find(gl => gl.program.label === "lens");
	const drawn = env.draws.length;
	stage.lost = true; // 通知还没到，但已经丢了
	env.frame();
	assert.equal(env.draws.length, drawn, "没有对丢了的画布画");
	assert.equal(env.lensCanvases().length, 0);
	assert.deepEqual(
		env.timers.map(timer => timer.ms),
		[300],
		"安排重建",
	);
	env.runTimers();
	env.frame();
	assert.equal(env.lensCanvases().length, 1);
	assert.equal(api.supported(), true);
});

test("忙的时候（滚动、触摸）最多每秒约 60 帧：120Hz 的屏每两帧画一次，60Hz 的屏帧帧都画", () => {
	const { env } = start({ saved: { motion: false } }, [["card", [16, 100, 358, 300]]]);
	env.settle();
	const lensDraws = () => env.draws.filter(draw => draw.label === "lens").length;
	let mark = lensDraws();
	env.fire("scroll");
	for (let index = 0; index < 20; index++) env.frame(8);
	const fast = lensDraws() - mark;
	assert.ok(fast >= 9 && fast <= 11, `8 毫秒一帧的屏上 20 帧画了 ${fast} 次`);

	env.settle();
	mark = lensDraws();
	env.fire("scroll");
	for (let index = 0; index < 20; index++) env.frame(16);
	assert.ok(lensDraws() - mark >= 19, "16 毫秒一帧的屏帧帧都画");
});

test("建画布延后到定时器里（等页面脚本都跑完、在等数据的空档）：脚本一运行完 siriGlass 就能用，但还没建任何画布", () => {
	const env = createGlassEnv();
	env.bootDeferred();
	assert.equal(env.contexts.length, 0);
	assert.equal(env.backdrop(), null);
	assert.deepEqual(plain(env.api().look()), DEFAULTS);
	assert.equal(env.api().supported(), null);
	assert.deepEqual(
		env.timers.map(timer => timer.ms),
		[0],
	);
	env.runTimers();
	assert.equal(env.contexts.length, 2);
	assert.equal(env.api().supported(), true);
});

test("监听的事情：滚动、改尺寸、触摸、过渡和动画、输入、元素增删——一有变化就醒来画；画面藏起来的事也听", () => {
	const { env } = start({ saved: { motion: false } });
	const types = env.listeners.window.map(item => item.type);
	for (const type of ["scroll", "resize", "orientationchange", "touchstart", "touchmove", "touchend", "transitionrun", "transitionend", "animationstart", "animationend", "input", "change", "focusin", "focusout"]) {
		assert.ok(types.includes(type), type);
	}
	for (const item of env.listeners.window) assert.deepEqual(plain(item.options), { capture: true, passive: true }, `${item.type} 要在捕获阶段听（内部滚动区域的 scroll 不冒泡），而且是被动的`);
	assert.ok(env.listeners.document.some(item => item.type === "visibilitychange"));
	assert.equal(env.observers.length, 1);
	assert.deepEqual(plain(env.observers[0].options), { childList: true, subtree: true });
	assert.equal(env.observers[0].target, env.body);
	assert.ok(env.schemeListeners.some(item => item.query === DARK && item.type === "change"), "浅色 / 深色切换时重新读颜色");
});

test("深色 / 浅色切换：重新读样式变量，下一帧用新颜色画", () => {
	const { env } = start({ saved: { motion: false } }, [["card", [16, 100, 358, 100]]]);
	assert.deepEqual(plain(lens(env).u_tint), [1, 1, 1, 0.5]);
	env.vars["--glass"] = "rgba(24,28,48,.72)";
	env.media.add(DARK);
	for (const item of env.schemeListeners) if (item.query === DARK) item.listener({});
	env.frame();
	assert.deepEqual(plain(lens(env).u_tint), [24 / 255, 28 / 255, 48 / 255, 0.72]);
	assert.deepEqual(plain(lens(env).u_rim), [0.5, 0.16, 2.5, 3.927]);
});

test("订阅：外观变了、不能用了都会通知；取消订阅后不再通知", () => {
	const { api } = start();
	let calls = 0;
	const stop = api.subscribe(() => calls++);
	api.set({ depth: 0.2 });
	api.reset();
	assert.equal(calls, 2);
	stop();
	api.set({ depth: 0.9 });
	assert.equal(calls, 2);
});

test("可调范围：深度 0–1、弯曲度 0–3、色散 0–3、缩放 1–1.6、磨砂 0–1", () => {
	assert.deepEqual(plain(start().api.ranges()), { depth: [0, 1], bend: [0, 3], dispersion: [0, 3], zoom: [1, 1.6], frost: [0, 1] });
});
