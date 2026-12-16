import { NOTICE_ID, NOTICE_KEY } from "../src/notice-info.mjs";

/**
 * 一个最小的 Surge 脚本环境，用来在 Node 里跑脚本：
 * - $httpClient 用 Node 的 fetch 真实发请求（可以用 route 把官方域名改到本地假上游），支持 binary-mode；
 *   默认只允许访问本机（127.0.0.1），其它地址一律拒绝并记入 blocked，防止测试误访问外网；
 * - $persistentStore 用 Map，单个值超过 4MB 时写入失败（和 Surge 一样）；一开始就记着迁移通知已看过，要测它的测试自己删掉 NOTICE_KEY；
 * - $notification.post 把通知记进 notifications；
 * - $done 把结果记下来，并能 await。
 * @param {{allowExternal?:boolean}} [options] allowExternal 为 true 时放开外网（仅用于手动的端到端试跑）
 * @returns {object} { globals, store, calls, blocked, notifications, done, route, reset(), waitDone() }
 */
export function createSurge({ allowExternal = false } = {}) {
	const store = new Map([[NOTICE_KEY, NOTICE_ID]]);
	const valueLimit = 4_000_000;
	const doneCalls = [];
	const calls = [];
	const blocked = [];
	const notifications = [];
	const waiters = [];
	const surge = { route: url => url };

	const httpClient = {};
	for (const method of ["get", "post", "put", "delete", "head", "options", "patch"]) {
		httpClient[method] = (options, callback) => {
			const opts = typeof options === "string" ? { url: options } : { ...options };
			calls.push({ method, ...opts });
			const target = surge.route(opts.url);
			if (!allowExternal && !/^http:\/\/127\.0\.0\.1[:/]/.test(target)) {
				blocked.push(opts.url);
				callback(`测试环境不允许访问外网：${opts.url}`);
				return;
			}
			const hasBody = method !== "get" && method !== "head";
			fetch(target, {
				method: method.toUpperCase(),
				headers: opts.headers,
				body: hasBody ? opts.body : undefined,
				signal: AbortSignal.timeout((opts.timeout ?? 5) * 1000),
			})
				.then(async res => callback(null, { status: res.status, headers: Object.fromEntries(res.headers) }, opts["binary-mode"] ? new Uint8Array(await res.arrayBuffer()) : await res.text()))
				.catch(error => callback(String(error?.cause?.code ?? error?.message ?? error)));
		};
	}

	return Object.assign(surge, {
		store,
		calls,
		blocked,
		notifications,
		done: doneCalls,
		globals: {
			$environment: { system: "iOS", "surge-version": "5.99.0" },
			$script: { name: "test", type: "http-request", startTime: Date.now() / 1000 },
			$persistentStore: {
				read: key => store.get(key) ?? null,
				write: (data, key) => {
					if (data === null) store.delete(key);
					else if (String(data).length > valueLimit) return false;
					else store.set(key, data);
					return true;
				},
			},
			$httpClient: httpClient,
			$notification: { post: (title, subtitle, body, options) => notifications.push({ title, subtitle, body, options }) },
			$done: payload => {
				doneCalls.push(payload);
				for (const resolve of waiters.splice(0)) resolve(payload);
			},
		},
		/** 清空本轮的记录（存储、请求、$done），保留 route */
		reset() {
			store.clear();
			store.set(NOTICE_KEY, NOTICE_ID);
			calls.length = 0;
			blocked.length = 0;
			notifications.length = 0;
			doneCalls.length = 0;
		},
		/** 等到 $done 被调用；已经调用过则立刻返回最近一次 */
		waitDone: () => (doneCalls.length ? Promise.resolve(doneCalls.at(-1)) : new Promise(resolve => waiters.push(resolve))),
	});
}
