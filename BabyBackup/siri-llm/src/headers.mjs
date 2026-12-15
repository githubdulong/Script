/**
 * 读请求头（名字不区分大小写：HTTP/2 的头名字是小写的，HTTP/1.1 的可能带大写）。
 * @param {Record<string, string>|undefined} headers 请求头
 * @param {string} name 头的名字
 * @returns {string} 值；没有时是空字符串
 */
export const headerOf = (headers, name) => String(Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] ?? "");
