// 在沙箱里运行打包后的脚本，模拟各平台的全局变量，返回传给 $done 的内容
import vm from "node:vm";

const logger = logs => {
  const f = (...a) => logs.push(a.join(" "));
  return { log: f, info: f, warn: f, error: f, debug: f };
};

export async function run(code, { env = "Surge", request, response, argument, store = new Map() } = {}) {
  const logs = [];
  let finish;
  const finished = new Promise(resolve => { finish = resolve; });
  const sandbox = {
    console: logger(logs),
    TextDecoder, TextEncoder, URL, URLSearchParams, setTimeout, clearTimeout,
    $request: request,
    $script: { startTime: Date.now() },
    $done: finish
  };
  if (response !== undefined) sandbox.$response = { ...response };
  if (argument !== undefined) sandbox.$argument = argument;

  const persistent = {
    read: k => (store.has(k) ? store.get(k) : null),
    write: (v, k) => { if (v === null) store.delete(k); else store.set(k, v); return true; }
  };
  switch (env) {
    case "Surge": sandbox.$environment = { "surge-version": "5.0" }; sandbox.$persistentStore = persistent; break;
    case "Stash": sandbox.$environment = { "stash-version": "3.0" }; sandbox.$persistentStore = persistent; break;
    case "Loon": sandbox.$loon = "3.5.1"; sandbox.$persistentStore = persistent; break;
    case "Quantumult X":
      sandbox.$task = {};
      sandbox.$prefs = {
        valueForKey: k => (store.has(k) ? store.get(k) : null),
        setValueForKey: (v, k) => { store.set(k, v); return true; },
        removeValueForKey: k => store.delete(k)
      };
      break;
    default: throw new Error(`未知平台 ${env}`);
  }

  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { timeout: 2000 });
  const timer = new Promise((_, reject) => setTimeout(() => reject(new Error("脚本没有调用 $done")), 3000));
  const out = await Promise.race([finished, timer]);
  // 跨沙箱对象原型不同，统一转成普通 JSON 方便断言
  return { out: JSON.parse(JSON.stringify(out ?? null)), logs, store };
}
