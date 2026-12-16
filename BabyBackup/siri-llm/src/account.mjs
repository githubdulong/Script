import { getBalance } from "./balance.mjs";
import { base64ToBytes } from "./bytes.mjs";
import { resolveConfig } from "./config.mjs";
import { isEnabled } from "./features.mjs";
import { complete, log, setLogLevel } from "./log.mjs";
import { announceMove } from "./notice.mjs";
import { loadArgs } from "./settings.mjs";

/** 读不出账号 ID 时用的占位值 */
const FALLBACK_ID = "0";
const SEPARATOR = " · ";

/**
 * 从请求头 `Authorization: Bearer <JWT>` 里读出账号 ID（JWT 里的 sub）。
 * 真实的账号接口返回的 id 就是这个值，所以本地生成也一样。
 * @param {Record<string, string>|undefined} headers 请求头（不区分大小写）
 * @returns {string} 账号 ID；读不出来时是 "0"
 */
export function accountId(headers) {
	try {
		const entry = Object.entries(headers ?? {}).find(([name]) => name.toLowerCase() === "authorization");
		const payload = String(entry?.[1] ?? "").split(" ").pop().split(".")[1];
		const sub = JSON.parse(String.fromCharCode(...base64ToBytes(payload))).sub;
		return sub ? String(sub) : FALLBACK_ID;
	} catch {
		return FALLBACK_ID;
	}
}

/**
 * 按模板生成账号名。模板用「 · 」分成几段，每段里可以放 {provider} {model} {balance}；
 * 哪一段里有内容为空的占位符，这一段就整段不显示。
 * @param {string} template 如 "{model} · {balance}"
 * @param {{provider?:string,model?:string,balance?:string}} values 各占位符的值
 * @returns {string} 生成的账号名；全部为空时返回空字符串
 */
export function renderAccountName(template, values) {
	return template
		.split(SEPARATOR)
		.map(segment => {
			let empty = false;
			const text = segment.replace(/\{(\w+)\}/g, (_, name) => {
				const value = values[name] ?? "";
				if (!value) empty = true;
				return value;
			});
			return empty ? "" : text.trim();
		})
		.filter(Boolean)
		.join(SEPARATOR);
}

/**
 * 设置页里显示的账号名。
 * @param {object} cfg resolveConfig 的结果（成功或失败都可以）
 * @param {string} [balance] 余额文本；查不到或这家不支持时不传
 * @returns {string} 配置好了按 AccountText 模板生成（全部为空时退回服务商名称），没配好显示「未配置」
 */
export function describeAccount(cfg, balance) {
	if (!cfg.ok) return `${cfg.label ?? "Siri 大模型"}${SEPARATOR}未配置`;
	return renderAccountName(cfg.accountText, { provider: cfg.label, model: cfg.model, balance }) || cfg.label;
}

/**
 * http-request 脚本入口：拦下 Siri 设置页取账号信息的请求，把账号名换成当前的模型名和余额。
 * 不会请求千问；出任何问题都原样放行。
 * @returns {Promise<void>} `$done` 被调用后结束
 */
export async function run() {
	try {
		const args = loadArgs();
		setLogLevel(args.LogLevel);
		announceMove();
		if (!isEnabled(args, "account")) {
			log.info("设置页账号名已在设置里关闭，原样放行");
			return complete({});
		}
		const cfg = resolveConfig(args);
		const name = describeAccount(cfg, cfg.ok ? await getBalance(cfg) : undefined);
		log.info(`账号信息：${name}`);
		complete({ response: { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ id: accountId(globalThis.$request?.headers), name }) } });
	} catch (error) {
		log.error(error?.message ?? error);
		complete({});
	}
}
