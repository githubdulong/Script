import { createSurge } from "./surge-env.mjs";

/** 测试里的定时器不能拖住 Node 进程：util 的 fetch 在 Quantumult X 上会留一个超时定时器 */
const quietTimeout = (fn, ms, ...args) => {
	const timer = setTimeout(fn, ms, ...args);
	timer.unref?.();
	return timer;
};

/** 把全局变量里的 $done 记录下来，并能 await */
function track(globals) {
	const done = [];
	const waiters = [];
	return {
		done,
		globals: {
			...globals,
			setTimeout: quietTimeout,
			clearTimeout,
			$done: payload => {
				done.push(payload);
				for (const resolve of waiters.splice(0)) resolve(payload);
			},
		},
		waitDone: () => (done.length ? Promise.resolve(done.at(-1)) : new Promise(resolve => waiters.push(resolve))),
	};
}

/**
 * 一个最小的 Quantumult X 脚本环境：只有 $task.fetch、$prefs、$notify、$done，
 * 没有 $environment、$httpClient、$notification、$persistentStore、$argument（和真机一样）。
 * $task.fetch 用 Node 的 fetch 真实发请求（可以用 route 改到本地假上游），只允许访问本机；失败时按真机的样子拒绝 { error }。
 * @returns {object} { globals, store, calls, notifications, done, route, reset(), waitDone() }
 */
export function createQuantumultX() {
	const store = new Map();
	const calls = [];
	const notifications = [];
	const env = track({});
	const qx = { route: url => url };

	env.globals.$task = {
		fetch: async options => {
			calls.push({ ...options });
			const target = qx.route(options.url);
			if (!/^http:\/\/127\.0\.0\.1[:/]/.test(target)) throw { error: `测试环境不允许访问外网：${options.url}` };
			const hasBody = !["GET", "HEAD"].includes(String(options.method ?? "GET").toUpperCase());
			try {
				const res = await fetch(target, { method: options.method ?? "GET", headers: options.headers, body: hasBody ? (options.body ?? options.bodyBytes) : undefined });
				const bytes = new Uint8Array(await res.arrayBuffer());
				return { statusCode: res.status, headers: Object.fromEntries(res.headers), body: new TextDecoder().decode(bytes), bodyBytes: bytes.buffer };
			} catch (error) {
				throw { error: String(error?.cause?.code ?? error?.message ?? error) };
			}
		},
	};
	env.globals.$prefs = {
		valueForKey: key => store.get(key) ?? null,
		setValueForKey: (value, key) => (store.set(key, value), true),
		removeValueForKey: key => store.delete(key),
	};
	env.globals.$notify = (title, subtitle, body) => notifications.push({ title, subtitle, body });

	return Object.assign(qx, {
		store,
		calls,
		notifications,
		done: env.done,
		globals: env.globals,
		waitDone: env.waitDone,
		/** 清空本轮的记录，保留 route */
		reset() {
			store.clear();
			calls.length = 0;
			notifications.length = 0;
			env.done.length = 0;
		},
	});
}

/**
 * 在 Surge 环境的基础上改成另一个工具：去掉 Surge 的标识，补上那个工具自己的标识和存储行为。
 * @param {object} extra 要补上的全局变量
 * @param {(store: Map) => object} persistent 返回这个工具的 $persistentStore
 * @returns {object} 和 createSurge 一样的环境
 */
function derive(extra, persistent) {
	const base = createSurge();
	const { $environment: _surge, ...rest } = base.globals;
	const env = track({ ...rest, ...extra, $persistentStore: persistent(base.store) });
	base.globals = env.globals;
	base.done = env.done;
	base.waitDone = env.waitDone;
	const reset = base.reset;
	base.reset = () => {
		reset();
		env.done.length = 0;
	};
	return base;
}

/** Loon：有 $loon；$persistentStore.write 的值是 undefined 或 null 时删除这一项 */
export const createLoon = () =>
	derive({ $loon: "iPhone 15 Pro; iOS 18.0", $script: { name: "test", type: "http-request", startTime: new Date() } }, store => ({
		read: key => store.get(key) ?? null,
		write: (value, key) => {
			if (value === undefined || value === null) store.delete(key);
			else store.set(key, value);
			return true;
		},
	}));

/** Stash：$environment 里有 stash-version；$persistentStore 没有删除接口，写入的值必须是字符串，读不到时给 undefined */
export const createStash = () =>
	derive({ $environment: { "stash-version": "3.1.0", system: "iOS" }, $script: { name: "test", type: "request", startTime: new Date() } }, store => ({
		read: key => store.get(key),
		write: (value, key) => {
			if (typeof value !== "string") return false;
			store.set(key, value);
			return true;
		},
	}));

/** Shadowrocket：有 $rocket，没有 $environment；$persistentStore 没有删除接口，写入的值必须是字符串，读不到时给 null */
export const createShadowrocket = () =>
	derive({ $rocket: "2.2.62", $script: { name: "test", type: "http-request", startTime: new Date() } }, store => ({
		read: key => store.get(key) ?? null,
		write: (value, key) => {
			if (typeof value !== "string") return false;
			store.set(key, value);
			return true;
		},
	}));
