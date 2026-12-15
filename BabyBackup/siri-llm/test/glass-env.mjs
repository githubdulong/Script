import vm from "node:vm";
import { glass } from "../src/web-glass.mjs";

// 玻璃折射脚本（src/web-glass.mjs）的测试环境：沙盒里的假浏览器和假 WebGL

const DEFAULT_VARS = {
	"--bg": "#e9edfb",
	"--g-o1a": "#fbcfe8",
	"--g-o1b": "#c084fc",
	"--g-o2a": "#a5f3fc",
	"--g-o2b": "#60a5fa",
	"--g-o3a": "#fde68a",
	"--g-o3b": "#fb923c",
	"--g-k1": "rgba(139,92,246,.5)",
	"--g-k2": "rgba(34,211,238,.42)",
	"--g-k3": "rgba(59,130,246,.42)",
	"--g-k4": "rgba(244,114,182,.42)",
	"--glass": "rgba(255,255,255,.5)",
	"--glass-nav": "rgba(255,255,255,.72)",
	"--glass-strong": "rgba(255,255,255,.78)",
	"--overlay": "rgba(14,19,40,.36)",
	"--sheen": "rgba(255,255,255,.4)",
};

const declaredIn = source => new Set([...source.matchAll(/uniform\s+\w+\s+([^;]+);/g)].flatMap(match => match[1].split(",").map(name => name.trim())));

class FakeClassList {
	constructor() {
		this.names = new Set();
	}
	add(name) {
		this.names.add(name);
	}
	remove(name) {
		this.names.delete(name);
	}
	contains(name) {
		return this.names.has(name);
	}
	toggle(name, force) {
		if (force === undefined ? !this.names.has(name) : force) this.names.add(name);
		else this.names.delete(name);
	}
}

// ".a,.b" → ["a", "b"]
const classesOf = selector => selector.split(",").map(part => part.trim().replace(/^\./, ""));

// 支持类名、逗号分隔、X:not(Y)
const matchesSelector = (element, selector) => {
	const not = /^(.*?):not\((.*)\)$/.exec(selector);
	if (not) return matchesSelector(element, not[1]) && !matchesSelector(element, not[2]);
	return classesOf(selector).some(name => element.classList.contains(name));
};

// saved：本地存储里原有的外观；media：成立的媒体查询；pixel：readPixels 读到的点
export function createGlassEnv({ webgl = true, compileFails = false, compileLog = "ERROR: 0:1: 假的编译错误", width = 390, height = 844, ratio = 2, saved, media = [], vars = {}, hidden = false, pixel = [200, 180, 220, 255] } = {}) {
	const env = {
		now: 1000,
		draws: [],
		copies: [],
		missing: [],
		contexts: [],
		raf: [],
		rafCalls: 0,
		rafId: 0,
		cancelled: 0,
		pixel,
		timers: [],
		observers: [],
		listeners: { window: [], document: [] },
		stored: new Map(),
		elements: [],
		media: new Set(media),
		vars: { ...DEFAULT_VARS, ...vars },
		view: { width, height },
	};
	if (saved !== undefined) env.stored.set("siri-llm-look", typeof saved === "string" ? saved : JSON.stringify(saved));

	const rect = (left, top, w, h) => ({ left, top, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top });

	const createGL = canvas => {
		const gl = {
			VERTEX_SHADER: 1,
			FRAGMENT_SHADER: 2,
			COMPILE_STATUS: 3,
			LINK_STATUS: 4,
			ARRAY_BUFFER: 5,
			STATIC_DRAW: 6,
			FLOAT: 7,
			TRIANGLES: 8,
			RGBA: 9,
			UNSIGNED_BYTE: 10,
			lost: false,
			isContextLost: () => gl.lost,
			readPixels(x, y, w, h, format, type, buffer) {
				buffer.set(env.pixel);
				gl.reads = [...(gl.reads ?? []), [x, y]];
			},
			canvas,
			viewportCalls: [],
			createShader: type => ({ type, source: "" }),
			shaderSource(shader, source) {
				shader.source = source;
			},
			compileShader() {},
			getShaderParameter: () => !compileFails,
			getShaderInfoLog: () => compileLog,
			createProgram: () => ({ shaders: [], values: {}, set: new Set() }),
			attachShader(program, shader) {
				program.shaders.push(shader);
			},
			linkProgram(program) {
				program.fragment = program.shaders.find(shader => shader.type === 2).source;
				program.declared = declaredIn(program.fragment);
				program.label = program.fragment.includes("u_bezel") ? "lens" : "backdrop";
				env.programs.push(program);
			},
			getProgramParameter: () => true,
			useProgram(program) {
				gl.program = program;
			},
			createBuffer: () => ({}),
			bindBuffer() {},
			bufferData() {},
			getAttribLocation: () => 0,
			enableVertexAttribArray() {},
			vertexAttribPointer() {},
			getUniformLocation(program, name) {
				if (program.declared.has(name)) return { name };
				env.missing.push({ program: program.label, name });
				return null;
			},
			viewport(...args) {
				gl.viewportCalls.push(args);
				gl.lastViewport = args;
			},
			drawArrays() {
				const program = gl.program;
				env.draws.push({ label: program.label, viewport: gl.lastViewport, values: { ...program.values }, unset: [...program.declared].filter(name => !program.set.has(name)), canvas });
			},
			getExtension: name =>
				name === "WEBGL_lose_context"
					? {
							loseContext() {
								gl.lost = true;
								env.lost.push(canvas);
								for (const listener of canvas.listeners.webglcontextlost ?? []) listener({ preventDefault() {} });
							},
						}
					: null,
		};
		for (const count of [1, 2, 3, 4]) {
			gl["uniform" + count + "f"] = (at, ...values) => {
				gl.program.values[at.name] = values;
				gl.program.set.add(at.name);
			};
		}
		return gl;
	};
	env.programs = [];
	env.lost = [];

	const createElementBase = () => ({
		classList: new FakeClassList(),
		attrs: {},
		listeners: {},
		parentNode: null,
		isConnected: false,
		className: "",
		setAttribute(name, value) {
			this.attrs[name] = String(value);
		},
		addEventListener(type, listener) {
			(this.listeners[type] ??= []).push(listener);
		},
		remove() {
			if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this);
			this.parentNode = null;
			this.isConnected = false;
		},
	});

	const createCanvas = () => {
		const canvas = {
			...createElementBase(),
			tagName: "CANVAS",
			width: 300,
			height: 150,
			id: "",
			gl: null,
			ctx: null,
			getContext(kind) {
				if (kind === "webgl") {
					if (!webgl) return null;
					canvas.gl = createGL(canvas);
					env.contexts.push(canvas.gl);
					return canvas.gl;
				}
				canvas.ctx = {
					globalCompositeOperation: "source-over",
					drawImage: (...args) => env.copies.push({ target: canvas, mode: canvas.ctx.globalCompositeOperation, args }),
				};
				return canvas.ctx;
			},
			getBoundingClientRect: () => (canvas.id === "glass-bg" ? rect(0, 0, env.view.width, env.view.height) : rect(0, 0, 0, 0)),
		};
		return canvas;
	};

	// classes 如 "card"，box 是 [左, 上, 宽, 高]
	env.el = (classes, box, { radius = "24px", inMask = false, attach = true } = {}) => {
		const element = {
			...createElementBase(),
			tagName: "DIV",
			children: [],
			box,
			radius,
			inMask,
			append(...nodes) {
				for (const node of nodes) {
					node.remove?.();
					node.parentNode = element;
					node.isConnected = element.isConnected;
					element.children.push(node);
				}
			},
			matches: selector => matchesSelector(element, selector),
			closest: selector => (selector === ".mask" && element.inMask ? { classList: { contains: name => name === "mask" } } : null),
			getBoundingClientRect: () => rect(...element.box),
		};
		for (const name of classes.split(" ")) element.classList.add(name);
		if (attach) env.attach(element);
		return element;
	};
	env.attach = element => {
		element.isConnected = true;
		for (const child of element.children) child.isConnected = true;
		env.elements.push(element);
	};
	env.detach = element => {
		element.isConnected = false;
		for (const child of element.children) child.isConnected = false;
		env.elements = env.elements.filter(item => item !== element);
	};

	const documentElement = { classList: new FakeClassList() };
	const body = {
		...createElementBase(),
		children: [],
		isConnected: true,
		prepend(node) {
			node.remove?.();
			node.parentNode = body;
			node.isConnected = true;
			body.children.unshift(node);
		},
	};

	const sandbox = {
		window: { addEventListener: (type, listener, options) => env.listeners.window.push({ type, listener, options }) },
		document: {
			documentElement,
			body,
			get hidden() {
				return env.hidden;
			},
			createElement: tag => {
				if (tag !== "canvas") throw new Error(`测试环境只会造画布：${tag}`);
				return createCanvas();
			},
			querySelectorAll: selector => {
				const names = classesOf(selector);
				return env.elements.filter(element => element.isConnected && names.some(name => element.classList.contains(name)));
			},
			addEventListener: (type, listener) => env.listeners.document.push({ type, listener }),
		},
		matchMedia: query => ({ matches: env.media.has(query), addEventListener: (type, listener) => (env.schemeListeners ??= []).push({ type, listener, query }) }),
		localStorage: {
			getItem: key => env.stored.get(key) ?? null,
			setItem: (key, value) => env.stored.set(key, String(value)),
			removeItem: key => env.stored.delete(key),
		},
		getComputedStyle: element =>
			element === documentElement
				? { getPropertyValue: name => env.vars[name] ?? "" }
				: { borderTopLeftRadius: element.radius, borderTopRightRadius: element.radius, borderBottomRightRadius: element.radius, borderBottomLeftRadius: element.radius },
		performance: { now: () => env.now },
		setTimeout: (callback, ms) => env.timers.push({ callback, ms }),
		requestAnimationFrame: callback => {
			env.rafCalls++;
			const id = ++env.rafId;
			env.raf.push({ id, callback });
			return id;
		},
		cancelAnimationFrame: id => {
			const before = env.raf.length;
			env.raf = env.raf.filter(item => item.id !== id);
			env.cancelled += before - env.raf.length;
		},
		MutationObserver: class {
			constructor(callback) {
				this.callback = callback;
				env.observers.push(this);
			}
			observe(target, options) {
				this.target = target;
				this.options = options;
			}
		},
		devicePixelRatio: ratio,
	};
	vm.createContext(sandbox);
	env.sandbox = sandbox;
	env.hidden = hidden;
	env.body = body;
	env.documentElement = documentElement;

	env.run = script => vm.runInContext(script, sandbox);
	// 不跑定时器（脚本把建画布延后到定时器里）
	env.bootDeferred = () => env.run(`(${glass.toString()})();`);
	env.boot = () => {
		env.bootDeferred();
		env.runTimers();
	};
	env.api = () => sandbox.siriGlass;

	env.frame = (ms = 16) => {
		env.now += ms;
		const callbacks = env.raf.splice(0);
		for (const item of callbacks) item.callback(env.now);
		return callbacks.length;
	};
	// 走到没有排着的帧为止，返回走了几帧
	env.settle = (ms = 16, limit = 200) => {
		let frames = 0;
		while (env.raf.length && frames < limit) {
			env.frame(ms);
			frames++;
		}
		return frames;
	};
	env.runTimers = () => {
		for (const timer of env.timers.splice(0)) timer.callback();
	};
	env.fire = type => {
		for (const item of env.listeners.window) if (item.type === type) item.listener({ type });
	};
	env.mutate = () => {
		for (const observer of env.observers) observer.callback([]);
	};
	env.setHidden = value => {
		env.hidden = value;
		for (const item of env.listeners.document) if (item.type === "visibilitychange") item.listener({});
	};
	env.setView = (w, h) => {
		env.view = { width: w, height: h };
	};
	env.backdrop = () => body.children.find(child => child.id === "glass-bg") ?? null;
	env.lensCanvases = () => env.elements.flatMap(element => element.children.filter(child => child.className === "lens"));
	env.lastDraw = label => [...env.draws].reverse().find(draw => draw.label === label) ?? null;
	return env;
}

// 假的 siriGlass：calls 记下每次调用，breakDown 模拟中途画不了
export function fakeGlass({ supported = true, look = {}, reason = "没有 WebGL" } = {}) {
	const defaults = { on: true, motion: true, depth: 0.55, bend: 1.7, dispersion: 1.4, zoom: 1, frost: 0.55 };
	const state = { ...defaults, ...look };
	const listeners = new Set();
	const notify = () => listeners.forEach(listener => listener());
	const stub = {
		calls: [],
		available: supported,
		reason: supported ? "" : reason,
		look: () => ({ ...state }),
		defaults: () => ({ ...defaults }),
		ranges: () => ({ depth: [0, 1], bend: [0, 3], dispersion: [0, 3], zoom: [1, 1.6], frost: [0, 1] }),
		supported: () => stub.available,
		failure: () => stub.reason,
		set(patch) {
			stub.calls.push(["set", { ...patch }]);
			Object.assign(state, patch);
			notify();
		},
		reset() {
			stub.calls.push(["reset"]);
			Object.assign(state, defaults);
			notify();
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		breakDown(why = "画布一直被系统收回") {
			stub.available = false;
			stub.reason = why;
			notify();
		},
	};
	return stub;
}
