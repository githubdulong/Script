// 主题与 Safari 顶栏联动（原生 CSS 高斯模糊 / 简约双主题，无 WebGL 画布开销）；整个函数会被 toString 嵌进页面，不能引用外部变量
export function glass() {
	"use strict";

	const KEY = "siri-llm-look";
	const BASE = { theme: "glass" };
	const THEME_COLOR = { glass: ["#eef2f6", "#0f131a"], minimal: ["#f2f2f7", "#000000"] };

	const defaults = () => ({ ...BASE });
	const pick = raw => {
		const source = raw && typeof raw === "object" ? raw : {};
		const out = {};
		if (source.theme === "glass" || source.theme === "minimal") out.theme = source.theme;
		return out;
	};

	const load = () => {
		let saved = null;
		try {
			saved = JSON.parse(localStorage.getItem(KEY));
		} catch {}
		return pick(saved);
	};

	let own = load();
	const compose = () => ({ ...defaults(), ...own });
	const save = () => {
		try {
			if (Object.keys(own).length) localStorage.setItem(KEY, JSON.stringify(own));
			else localStorage.removeItem(KEY);
		} catch {}
	};

	let look = compose();
	const listeners = new Set();
	const notify = () => listeners.forEach(listener => listener());

	const isDarkScheme = () => {
		try {
			return Boolean(matchMedia("(prefers-color-scheme: dark)").matches);
		} catch {
			return false;
		}
	};

	const applyTheme = () => {
		const minimal = look.theme === "minimal";
		document.documentElement.classList.toggle("theme-minimal", minimal);
		const [light, dark] = THEME_COLOR[minimal ? "minimal" : "glass"];
		const active = isDarkScheme() ? dark : light;
		for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
			const media = String(meta.getAttribute?.("media") ?? "");
			meta.setAttribute("content", media.includes("dark") ? dark : media.includes("light") ? light : active);
		}
	};

	const syncScroll = () => {
		const y = typeof window !== "undefined" ? window.scrollY || window.pageYOffset || 0 : 0;
		document.documentElement.classList.toggle("scrolled", y > 4);
	};

	const api = {
		look: () => ({ ...look }),
		defaults,
		set(patch) {
			own = { ...own, ...pick(patch) };
			look = compose();
			save();
			applyTheme();
			notify();
		},
		reset() {
			own = {};
			look = compose();
			try {
				localStorage.removeItem(KEY);
			} catch {}
			applyTheme();
			notify();
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
	globalThis.siriGlass = api;

	applyTheme();
	syncScroll();
	if (typeof window !== "undefined") {
		window.addEventListener("scroll", syncScroll, { passive: true });
	}
	try {
		matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
			applyTheme();
			notify();
		});
	} catch {}
}
