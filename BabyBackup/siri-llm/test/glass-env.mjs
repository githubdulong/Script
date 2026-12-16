import vm from "node:vm";
import { glass } from "../src/web-glass.mjs";

// 主题与 Safari 顶栏脚本（src/web-glass.mjs）的测试环境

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

export function createGlassEnv({ saved, media = [], scrollY = 0 } = {}) {
	const env = {
		stored: new Map(),
		media: new Set(media),
		listeners: { window: [] },
		schemeListeners: [],
		scrollY,
	};
	if (saved !== undefined) env.stored.set("siri-llm-look", typeof saved === "string" ? saved : JSON.stringify(saved));

	const documentElement = { classList: new FakeClassList() };
	const metas = [
		{
			attrs: { name: "theme-color", content: "#eef2f6" },
			getAttribute(name) {
				return this.attrs[name] ?? null;
			},
			setAttribute(name, value) {
				this.attrs[name] = String(value);
			},
		},
		{
			attrs: { name: "theme-color", content: "#eef2f6", media: "(prefers-color-scheme: light)" },
			getAttribute(name) {
				return this.attrs[name] ?? null;
			},
			setAttribute(name, value) {
				this.attrs[name] = String(value);
			},
		},
		{
			attrs: { name: "theme-color", content: "#0f131a", media: "(prefers-color-scheme: dark)" },
			getAttribute(name) {
				return this.attrs[name] ?? null;
			},
			setAttribute(name, value) {
				this.attrs[name] = String(value);
			},
		},
	];
	env.themeColors = () => metas.map(meta => meta.attrs.content);
	env.documentElement = documentElement;

	const windowObj = {
		get scrollY() {
			return env.scrollY;
		},
		addEventListener: (type, listener, options) => env.listeners.window.push({ type, listener, options }),
	};

	const sandbox = {
		window: windowObj,
		document: {
			documentElement,
			querySelectorAll: selector => (selector === 'meta[name="theme-color"]' ? metas : []),
		},
		matchMedia: query => ({
			matches: env.media.has(query),
			addEventListener: (type, listener) => env.schemeListeners.push({ type, listener, query }),
		}),
		localStorage: {
			getItem: key => env.stored.get(key) ?? null,
			setItem: (key, value) => env.stored.set(key, String(value)),
			removeItem: key => env.stored.delete(key),
		},
	};
	vm.createContext(sandbox);
	env.sandbox = sandbox;
	env.run = script => vm.runInContext(script, sandbox);
	env.boot = () => env.run(`(${glass.toString()})();`);
	env.api = () => sandbox.siriGlass;
	env.scroll = y => {
		env.scrollY = y;
		for (const item of env.listeners.window) if (item.type === "scroll") item.listener({ type: "scroll" });
	};
	return env;
}

// 假的 siriGlass：和真实接口完全一致
export function fakeGlass({ look = {} } = {}) {
	const defaults = { theme: "glass" };
	const state = { ...defaults, ...look };
	const listeners = new Set();
	const notify = () => listeners.forEach(listener => listener());
	const stub = {
		calls: [],
		look: () => ({ ...state }),
		defaults: () => ({ ...defaults }),
		set(patch) {
			stub.calls.push(["set", { ...patch }]);
			if (patch && (patch.theme === "glass" || patch.theme === "minimal")) state.theme = patch.theme;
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
	};
	return stub;
}
