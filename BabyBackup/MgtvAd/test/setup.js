// 测试环境：伪装成 Surge，存储用内存。必须在 import 任何 src 模块之前先 import 本文件
export const store = new Map();

globalThis.$environment = { "surge-version": "5.0" };
globalThis.$script = { startTime: 0 };
globalThis.$persistentStore = {
  read: k => (store.has(k) ? store.get(k) : null),
  write: (v, k) => {
    if (v === null) store.delete(k);
    else store.set(k, v);
    return true;
  }
};
