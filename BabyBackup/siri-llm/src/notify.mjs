import { log } from "./log.mjs";
import { APP } from "./platform.mjs";

/** 点通知打开网址的参数：Surge 写在手册里；其余照 util 的通知适配 */
const openUrl = url => ({ Loon: { openUrl: url }, "Quantumult X": { "open-url": url } })[APP] ?? { action: "open-url", url };

/**
 * 弹一条系统通知（Quantumult X 没有 $notification，用它的 $notify）。
 * 直接调用平台自己的接口：util 的通知函数会往日志里打印带 emoji 的内容。
 * 环境里没有通知接口（Surge 版本太旧）、或者弹通知时出错，都只记一条警告，
 * 不能因为一条通知而影响脚本正常结束。
 * @param {string} title 标题
 * @param {string} subtitle 副标题
 * @param {string} body 正文
 * @param {string} [url] 点击通知后打开的网址；不给就只传三个参数（老版本 Surge 只认三个）
 */
export function notify(title, subtitle, body, url) {
	try {
		const extra = url ? [openUrl(url)] : [];
		if (globalThis.$notification) globalThis.$notification.post(title, subtitle, body, ...extra);
		else globalThis.$notify?.(title, subtitle, body, ...extra);
	} catch (error) {
		log.warn(`通知没发出去：${error?.message ?? error}`);
	}
}
