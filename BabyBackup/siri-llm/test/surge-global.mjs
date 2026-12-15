import { createSurge } from "./surge-env.mjs";

/**
 * 把 Surge 全局变量装到当前进程。
 * 必须在 import 任何 util / src 模块之前先 import 本文件：
 * util 在加载时用 $environment 判断自己跑在哪个 App 里，晚了就会被识别成别的平台。
 */
export const surge = createSurge();
Object.assign(globalThis, surge.globals);

/**
 * 模拟 Surge 触发一次 http-request / generic 脚本。
 * @param {{body?:object|string,argument?:string,trigger?:string,url?:string,headers?:object}} options 请求体、argument 字符串、面板触发方式、请求地址与请求头
 */
export function setInput({ body, argument, trigger, url = "https://prod-yabuli.qianwen.com/v1/sessions/responses", headers = {} } = {}) {
	globalThis.$request = { url, method: "POST", headers, body: typeof body === "string" || body === undefined ? body : JSON.stringify(body) };
	globalThis.$argument = argument;
	globalThis.$trigger = trigger;
}
