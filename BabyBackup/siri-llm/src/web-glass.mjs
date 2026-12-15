// 玻璃折射和动态背景，参考 Glisse（https://glisse.kelvinzhang.com，MIT）；整个函数会被 toString 嵌进页面，不能引用外部变量
export function glass() {
	"use strict";

	const KEY = "siri-llm-look";
	const SELECTOR = ".card,.tabs,.savebar,.sheet,.dialog";
	const NUMBERS = { depth: [0, 1], bend: [0, 3], dispersion: [0, 3], zoom: [1, 1.6], frost: [0, 1] };
	const BASE = { depth: 0.55, bend: 1.7, dispersion: 1.4, zoom: 1, frost: 0.55 };
	// --sheen 渐隐的高度，和样式表里的渐变一致
	const FADE = { card: 0.48, nav: 0.6, strong: 0.4 };

	const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
	const query = text => {
		try {
			return matchMedia(text).matches;
		} catch {
			return false;
		}
	};
	const calm = () => query("(prefers-reduced-motion: reduce)");
	const plain = () => query("(prefers-reduced-transparency: reduce)") || query("(prefers-contrast: more)") || query("(forced-colors: active)");
	const defaults = () => ({ ...BASE, on: !calm() && !plain(), motion: !calm() });

	// 只留合法项，数字夹在范围内
	const pick = raw => {
		const source = raw && typeof raw === "object" ? raw : {};
		const out = {};
		for (const key of ["on", "motion"]) if (typeof source[key] === "boolean") out[key] = source[key];
		for (const [key, [low, high]] of Object.entries(NUMBERS)) if (Number.isFinite(source[key])) out[key] = clamp(source[key], low, high);
		return out;
	};

	const load = () => {
		let saved = null;
		try {
			saved = JSON.parse(localStorage.getItem(KEY));
		} catch {}
		return pick(saved);
	};
	// 只存用户设过的项，其余跟着系统偏好走
	let own = load();
	const compose = () => ({ ...defaults(), ...own });
	const save = () => {
		try {
			localStorage.setItem(KEY, JSON.stringify(own));
		} catch {}
	};

	let look = compose();
	// null 表示还没试过
	let supported = null;
	// 画不了的原因，外观卡片里显示
	let failure = "";
	const listeners = new Set();
	const notify = () => listeners.forEach(listener => listener());

	const rgba = text => {
		const value = String(text).trim();
		const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
		if (hex) {
			const full = hex[1].length === 3 ? [...hex[1]].map(digit => digit + digit).join("") : hex[1];
			const number = Number.parseInt(full, 16);
			return [(number >> 16) / 255, ((number >> 8) & 255) / 255, (number & 255) / 255, 1];
		}
		const parts = /^rgba?\(/i.test(value) ? value.match(/-?\d*\.?\d+/g) : null;
		if (parts && parts.length >= 3) return [parts[0] / 255, parts[1] / 255, parts[2] / 255, parts.length > 3 ? Number(parts[3]) : 1];
		return [0, 0, 0, 1];
	};
	let colors = null;
	const readColors = () => {
		const style = getComputedStyle(document.documentElement);
		const get = name => rgba(style.getPropertyValue(name));
		colors = {
			base: get("--bg"),
			orbs: ["--g-o1a", "--g-o1b", "--g-o2a", "--g-o2b", "--g-o3a", "--g-o3b"].map(get),
			blobs: ["--g-k1", "--g-k2", "--g-k3", "--g-k4"].map(get),
			tint: { card: get("--glass"), nav: get("--glass-nav"), strong: get("--glass-strong") },
			overlay: get("--overlay"),
			sheen: get("--sheen"),
			dark: query("(prefers-color-scheme: dark)"),
		};
	};

	const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.0,1.0);}";

	// 背景：四团色块 + 三颗彩球；sg 是磨砂半径（像素）
	const HEAD = `precision highp float;
uniform vec2 u_view;
uniform float u_time;
uniform vec3 u_base;
uniform vec4 u_o0,u_o1,u_o2,u_o3,u_o4,u_o5;
uniform vec4 u_k0,u_k1,u_k2,u_k3;
vec3 blob(vec3 c,vec2 p,vec2 at,float s,vec4 k,float b){
 vec2 d=p-at;
 float v=s*s+b*b;
 float a=k.a*(s*s/v)*exp(-dot(d,d)/(2.0*v));
 return mix(c,k.rgb,a);
}
vec3 orb(vec3 c,vec2 p,vec2 at,float r,vec4 ca,vec4 cb,float b){
 float d=length(p-at);
 float e=max(r*0.09,b);
 vec4 k=mix(ca,cb,smoothstep(0.0,r*0.62,d));
 float a=k.a*(1.0-smoothstep(r*0.66-e,r*0.66+e,d))/(1.0+b*b/(r*r));
 return mix(c,k.rgb,a);
}
vec3 bg(vec2 px,float sg){
 vec2 v=u_view;
 float t=u_time;
 float mx=max(v.x,v.y);
 float mn=min(v.x,v.y);
 float s=0.17*mx;
 vec3 c=u_base;
 c=blob(c,px,v*(vec2(0.06,0.0)+0.05*vec2(sin(t*0.13),cos(t*0.11))),s,u_k0,sg);
 c=blob(c,px,v*(vec2(1.0,0.06)+0.05*vec2(cos(t*0.12+1.0),sin(t*0.1))),s,u_k1,sg);
 c=blob(c,px,v*(vec2(0.96,1.0)+0.05*vec2(sin(t*0.09+2.0),cos(t*0.14))),s,u_k2,sg);
 c=blob(c,px,v*(vec2(0.0,0.96)+0.05*vec2(cos(t*0.11+3.0),sin(t*0.13+1.0))),s,u_k3,sg);
 float r=clamp(0.3*mn,90.0,200.0);
 c=orb(c,px,v*(vec2(0.78,0.22)+vec2(0.16*sin(t*0.115+0.5),0.12*cos(t*0.093))),r,u_o0,u_o1,sg);
 c=orb(c,px,v*(vec2(0.18,0.7)+vec2(0.14*cos(t*0.087+1.7),0.16*sin(t*0.104+0.3))),r*1.27,u_o2,u_o3,sg);
 c=orb(c,px,v*(vec2(0.84,0.62)+vec2(0.1*sin(t*0.131+2.4),0.18*cos(t*0.079+1.1))),r*0.63,u_o4,u_o5,sg);
 return c;
}
float grain(vec2 p){return (fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453)-0.5)/255.0;}
`;

	const BACKDROP = `${HEAD}
uniform vec2 u_pix;
void main(){
 vec2 px=vec2(gl_FragCoord.x,u_pix.y-gl_FragCoord.y)/u_pix*u_view;
 gl_FragColor=vec4(bg(px,0.0)+grain(gl_FragCoord.xy),1.0);
}`;

	// 玻璃：边缘折射、色散、磨砂、打光
	const LENS = `${HEAD}
uniform vec2 u_size,u_origin,u_dev,u_k;
uniform float u_dh,u_bezel,u_reach,u_disp,u_zoom,u_frost,u_sat,u_fade;
uniform vec4 u_radii,u_tint,u_rim,u_dim,u_sheen;
float sdf(vec2 c){
 float r=c.x<0.0?(c.y<0.0?u_radii.x:u_radii.w):(c.y<0.0?u_radii.y:u_radii.z);
 vec2 q=abs(c)-u_size*0.5+r;
 return min(max(q.x,q.y),0.0)+length(max(q,0.0))-r;
}
void main(){
 vec2 loc=vec2((u_dev.x+gl_FragCoord.x)*u_k.x,(u_dev.y+u_dh-gl_FragCoord.y)*u_k.y);
 vec2 c=loc-u_size*0.5;
 float d=sdf(c);
 float t=clamp(-d/max(u_bezel,0.001),0.0,1.0);
 vec2 g=vec2(sdf(c+vec2(0.75,0.0))-sdf(c-vec2(0.75,0.0)),sdf(c+vec2(0.0,0.75))-sdf(c-vec2(0.0,0.75)));
 vec2 n=length(g)>0.0001?normalize(g):vec2(0.0,-1.0);
 float k=(1.0-t)*(1.0-t);
 vec2 at=u_origin+loc;
 vec2 mid=u_origin+u_size*0.5;
 at=mid+(at-mid)/u_zoom;
 vec2 pull=-n*(k*u_reach);
 float sg=u_frost*mix(0.2,1.0,t);
 vec3 col;
 if(k>0.003&&u_reach>0.01){
  col=vec3(bg(at+pull*(1.0+0.2*u_disp),sg).r,bg(at+pull*(1.0+0.1*u_disp),sg).g,bg(at+pull,sg).b);
 }else{
  col=bg(at,sg);
 }
 float l=dot(col,vec3(0.2126,0.7152,0.0722));
 col=clamp(mix(vec3(l),col,u_sat),0.0,1.0);
 col=mix(col,u_dim.rgb,u_dim.a);
 col=mix(col,u_tint.rgb,u_tint.a);
 col=mix(col,u_sheen.rgb,u_sheen.a*(1.0-clamp(loc.y/(u_size.y*u_fade),0.0,1.0)));
 vec2 light=vec2(cos(u_rim.w),sin(u_rim.w));
 float f=abs(dot(n,light));
 float edge=u_rim.x*smoothstep(-u_rim.z,0.0,d)*pow(f,1.4);
 float glow=u_rim.y*(1.0-t)*(1.0-t)*pow(f,2.0);
 col+=(1.0-col)*clamp(edge+glow,0.0,1.0);
 float cover=clamp(1.0-d,0.0,1.0);
 gl_FragColor=vec4((col+grain(gl_FragCoord.xy))*cover,cover);
}`;

	const context = canvas =>
		canvas.getContext("webgl", { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: "low-power" });

	// 返回设置 uniform 的函数
	const link = (gl, fragment) => {
		const compile = (type, source) => {
			const shader = gl.createShader(type);
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || "着色器编译失败");
			return shader;
		};
		const program = gl.createProgram();
		gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
		gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("着色器链接失败");
		gl.useProgram(program);
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
		const place = gl.getAttribLocation(program, "a");
		gl.enableVertexAttribArray(place);
		gl.vertexAttribPointer(place, 2, gl.FLOAT, false, 0, 0);
		const places = new Map();
		return (name, ...values) => {
			if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
			const at = places.get(name);
			if (at !== null) gl["uniform" + values.length + "f"](at, ...values);
		};
	};

	let stage = null;
	let backdrop = null;
	let quality = 1;
	// 背景时间，关了动态就停着
	let clock = 21;
	const lenses = new Map();

	const pixels = () => Math.min(globalThis.devicePixelRatio || 1, 2);

	// 背景和玻璃共用的 uniform
	const scene = (set, width, height) => {
		set("u_view", width, height);
		set("u_time", clock);
		set("u_base", ...colors.base.slice(0, 3));
		colors.orbs.forEach((color, index) => set("u_o" + index, ...color));
		colors.blobs.forEach((color, index) => set("u_k" + index, ...color));
	};

	const openBackdrop = () => {
		if (backdrop) return true;
		try {
			const canvas = document.createElement("canvas");
			canvas.id = "glass-bg";
			canvas.setAttribute("aria-hidden", "true");
			canvas.width = 2;
			canvas.height = 2;
			const gl = context(canvas);
			if (!gl) throw new Error("没有 WebGL");
			const mine = { canvas, gl, set: link(gl, BACKDROP) };
			// 自己关掉也会触发，只认还在用的那块
			canvas.addEventListener("webglcontextlost", event => {
				event.preventDefault();
				if (backdrop === mine) recover();
			});
			backdrop = mine;
			grace = 5;
			document.body.prepend(canvas);
			return true;
		} catch (error) {
			fail(error);
			return false;
		}
	};
	const closeBackdrop = () => {
		const old = backdrop;
		backdrop = null;
		if (!old) return;
		old.canvas.remove();
		old.gl.getExtension?.("WEBGL_lose_context")?.loseContext();
		old.canvas.width = old.canvas.height = 0;
	};

	const openStage = () => {
		if (stage) return true;
		try {
			const canvas = document.createElement("canvas");
			canvas.width = 2;
			canvas.height = 2;
			const gl = context(canvas);
			if (!gl) throw new Error("没有 WebGL");
			const mine = { canvas, gl, set: link(gl, LENS) };
			canvas.addEventListener("webglcontextlost", event => {
				event.preventDefault();
				if (stage === mine) recover();
			});
			stage = mine;
			grace = 5;
			supported = true;
			return true;
		} catch (error) {
			fail(error);
			return false;
		}
	};
	const closeStage = () => {
		for (const lens of lenses.values()) release(lens);
		lenses.clear();
		const old = stage;
		stage = null;
		if (!old) return;
		old.gl.getExtension?.("WEBGL_lose_context")?.loseContext();
		old.canvas.width = old.canvas.height = 0;
	};

	// 尺寸清零：手机上画布总内存有上限，不等垃圾回收
	const release = lens => {
		lens.canvas.remove();
		lens.canvas.width = lens.canvas.height = 0;
		lens.el.classList.remove("has-lens");
	};

	const attach = el => {
		const canvas = document.createElement("canvas");
		const ctx = canvas.getContext("2d");
		if (!ctx) return;
		canvas.className = "lens";
		canvas.setAttribute("aria-hidden", "true");
		el.append(canvas);
		lenses.set(el, { el, canvas, ctx, radii: null, kind: "card", dim: false, shown: false });
	};

	const readStyle = (lens, box) => {
		const style = getComputedStyle(lens.el);
		const cap = Math.min(box.width, box.height) / 2;
		lens.radii = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].map(value => Math.min(cap, Number.parseFloat(value) || 0));
		lens.kind = lens.el.matches(".tabs,.savebar") ? "nav" : lens.el.matches(".sheet,.dialog") ? "strong" : "card";
		lens.dim = Boolean(lens.el.closest(".mask"));
	};

	let rescan = true;
	const scanLenses = () => {
		rescan = false;
		for (const [el, lens] of lenses) {
			if (!el.isConnected) {
				release(lens);
				lenses.delete(el);
			} else if (lens.canvas.parentNode !== el) el.append(lens.canvas);
		}
		if (!stage) return;
		for (const el of document.querySelectorAll(SELECTOR)) if (!lenses.has(el)) attach(el);
	};

	const paintBackdrop = () => {
		const { canvas, gl, set } = backdrop;
		const box = canvas.getBoundingClientRect();
		if (box.width < 1 || box.height < 1) return null;
		const scale = pixels() * 0.6 * quality;
		const width = Math.max(2, Math.round(box.width * scale));
		const height = Math.max(2, Math.round(box.height * scale));
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
		}
		gl.viewport(0, 0, width, height);
		scene(set, box.width, box.height);
		set("u_pix", width, height);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		return box;
	};

	const MARGIN = 96;
	const paintLens = (lens, view) => {
		// 没改动时保存栏是藏着的
		if (lens.el.matches(".savebar:not(.show)")) return;
		const box = lens.el.getBoundingClientRect();
		if (box.width < 2 || box.height < 2) return;
		// 只画看得见的一截，四周多留一点
		const x0 = Math.max(0, view.left - MARGIN - box.left);
		const x1 = Math.min(box.width, view.right + MARGIN - box.left);
		const y0 = Math.max(0, view.top - MARGIN - box.top);
		const y1 = Math.min(box.height, view.bottom + MARGIN - box.top);
		if (x1 <= x0 || y1 <= y0) return;

		// 单块最多约 160 万像素
		const scale = Math.min(pixels() * quality, Math.sqrt(1.6e6 / (box.width * box.height)));
		const width = Math.max(2, Math.round(box.width * scale));
		const height = Math.max(2, Math.round(box.height * scale));
		if (lens.canvas.width !== width || lens.canvas.height !== height) {
			lens.canvas.width = width;
			lens.canvas.height = height;
			lens.radii = null;
		}
		if (!lens.radii) readStyle(lens, box);
		const kx = box.width / width;
		const ky = box.height / height;
		const dx = Math.floor(x0 / kx);
		const dy = Math.floor(y0 / ky);
		const dw = Math.min(width, Math.ceil(x1 / kx)) - dx;
		const dh = Math.min(height, Math.ceil(y1 / ky)) - dy;
		if (dw < 1 || dh < 1) return;

		const { canvas, gl, set } = stage;
		if (canvas.width < dw || canvas.height < dh) {
			canvas.width = Math.max(canvas.width, dw);
			canvas.height = Math.max(canvas.height, dh);
			stage.fresh = true;
		}
		gl.viewport(0, 0, dw, dh);
		if (stage.fresh || stage.clock !== clock || stage.view !== view) {
			scene(set, view.width, view.height);
			stage.fresh = false;
			stage.clock = clock;
			stage.view = view;
		}
		const bezel = look.depth * Math.min(28, Math.min(box.width, box.height) / 2);
		set("u_size", box.width, box.height);
		set("u_origin", box.left - view.left, box.top - view.top);
		set("u_dev", dx, dy);
		set("u_k", kx, ky);
		set("u_dh", dh);
		set("u_radii", ...lens.radii);
		set("u_bezel", bezel);
		set("u_reach", look.bend * bezel);
		set("u_disp", look.dispersion);
		set("u_zoom", look.zoom);
		set("u_frost", look.frost * 26);
		set("u_sat", 1.45);
		set("u_tint", ...colors.tint[lens.kind]);
		set("u_dim", ...(lens.dim ? colors.overlay : [0, 0, 0, 0]));
		set("u_sheen", ...colors.sheen);
		set("u_fade", FADE[lens.kind]);
		set("u_rim", colors.dark ? 0.5 : 0.95, colors.dark ? 0.16 : 0.38, 2.5, 3.927);
		gl.drawArrays(gl.TRIANGLES, 0, 3);

		// 头一次画完抽一点检查，全透明或全黑就是画空了
		if (!stage.checked && dw >= 40 && dh >= 40) {
			stage.checked = true;
			const pixel = new Uint8Array(4);
			gl.readPixels(dw >> 1, dh >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
			if (pixel[3] < 200 || pixel[0] + pixel[1] + pixel[2] === 0) throw new Error("画出来是空的或全黑");
		}

		// WebGL 原点在左下
		lens.ctx.drawImage(canvas, 0, canvas.height - dh, dw, dh, dx, dy, dw, dh);
		// 画出来之后才去掉普通毛玻璃
		if (!lens.shown) {
			lens.shown = true;
			lens.el.classList.add("has-lens");
		}
	};

	let frameId = 0;
	let dirty = true;
	let awake = 0;
	let lastDraw = 0;
	let lastTick = 0;
	let cost = 0;
	let slow = 0;
	let grace = 0;
	let lastLoss = 0;
	let burst = 0;
	let rebuild = false;

	const render = now => {
		const step = Math.min(0.1, Math.max(0, (now - lastTick) / 1000));
		lastTick = now;
		if (look.motion) clock += step;
		if (!colors) readColors();
		// 收回的通知是异步的，先查一下
		if (backdrop?.gl.isContextLost?.() || stage?.gl.isContextLost?.()) return recover();
		if (rescan) scanLenses();
		const view = backdrop ? paintBackdrop() : null;
		if (!view || !stage) return;
		const area = { left: view.left, top: view.top, right: view.right, bottom: view.bottom, width: view.width, height: view.height };
		for (const lens of lenses.values()) paintLens(lens, area);
	};

	const frame = now => {
		frameId = 0;
		if (document.hidden || (!backdrop && !stage)) return;
		const busy = dirty || now < awake;
		// 忙时最多约 60 帧，只有动态背景时约 30 帧
		if (now - lastDraw >= (busy ? 14 : 32)) {
			const started = performance.now();
			dirty = false;
			try {
				render(now);
			} catch (error) {
				fail(error);
				return;
			}
			lastDraw = now;
			const spent = performance.now() - started;
			cost = cost * 0.9 + spent * 0.1;
			// 连续太慢才降画质（只降不升），降到底还慢就放弃；刚建好的头几帧不算
			if (grace > 0) grace--;
			else {
				slow = spent > 24 ? slow + 1 : 0;
				if (slow >= (quality > 0.5 ? 8 : 24)) {
					slow = 0;
					if (quality <= 0.5) return fail("画得太慢");
					quality = Math.max(0.5, quality * 0.8);
					grace = 2;
					dirty = true;
				}
			}
		}
		if (look.motion || dirty || now < awake) frameId = requestAnimationFrame(frame);
	};

	// 有变化：接下来一阵子每帧都画
	const wake = (ms = 400) => {
		awake = Math.max(awake, performance.now() + ms);
		dirty = true;
		if (!frameId && !document.hidden && (backdrop || stage)) frameId = requestAnimationFrame(frame);
	};

	// 出问题：全撤掉，退回样式表里的毛玻璃
	function fail(reason) {
		supported = false;
		failure = String(reason?.message ?? reason ?? "").slice(0, 200);
		closeStage();
		closeBackdrop();
		notify();
	}

	// 画布被系统收回：撤掉重建，10 秒内连续超过 3 次就放弃
	function recover() {
		const now = performance.now();
		burst = now - lastLoss < 10000 ? burst + 1 : 1;
		lastLoss = now;
		if (burst > 3) return fail("画布一直被系统收回");
		closeStage();
		closeBackdrop();
		rebuild = true;
		if (!document.hidden) setTimeout(rebuildNow, 300);
	}
	function rebuildNow() {
		if (!rebuild) return;
		rebuild = false;
		sync();
	}

	const sync = () => {
		if (supported === false) return;
		if (look.on || look.motion) {
			if (!openBackdrop()) return;
		} else closeBackdrop();
		if (look.on) {
			if (!openStage()) return;
		} else closeStage();
		rescan = true;
		wake();
	};

	const api = {
		look: () => ({ ...look }),
		defaults,
		ranges: () => ({ ...NUMBERS }),
		supported: () => supported,
		failure: () => failure,
		set(patch) {
			own = { ...own, ...pick(patch) };
			look = compose();
			save();
			sync();
			notify();
		},
		reset() {
			own = {};
			look = compose();
			try {
				localStorage.removeItem(KEY);
			} catch {}
			sync();
			notify();
		},
		// 诊断用
		stats: () => ({ lenses: lenses.size, shown: [...lenses.values()].filter(lens => lens.shown).length, quality, cost: Math.round(cost * 10) / 10, backdrop: Boolean(backdrop), stage: Boolean(stage), running: Boolean(frameId) }),
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
	globalThis.siriGlass = api;

	for (const type of ["scroll", "resize", "orientationchange", "touchstart", "touchmove", "touchend", "transitionrun", "transitionend", "animationstart", "animationend", "input", "change", "focusin", "focusout"]) {
		window.addEventListener(type, () => wake(), { capture: true, passive: true });
	}
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) return;
		lastTick = performance.now();
		// 后台时排的帧可能被丢掉，先作废再重排
		if (frameId) {
			cancelAnimationFrame(frameId);
			frameId = 0;
		}
		if (rebuild) rebuildNow();
		else wake();
	});
	try {
		matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
			colors = null;
			wake();
		});
	} catch {}
	new MutationObserver(() => {
		rescan = true;
		wake();
	}).observe(document.body, { childList: true, subtree: true });

	lastTick = performance.now();
	// 延后建画布，不拖慢第一屏
	setTimeout(sync, 0);
}
