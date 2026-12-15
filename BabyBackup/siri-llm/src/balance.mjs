import { USER_AGENT } from "./constants.mjs";
import { fetch } from "./deps.mjs";
import { failureText } from "./llm.mjs";
import { log } from "./log.mjs";
import { readState, saveBalance } from "./state.mjs";

/** 余额缓存多久（毫秒）。账号信息、面板每次打开都会问，缓存能避免反复请求 */
const TTL = 5 * 60 * 1000;
const SYMBOLS = { CNY: "¥", USD: "$" };

/**
 * 把金额格式化成 ¥110.00 这样的文本。
 * @param {string} currency 币种代码，如 CNY
 * @param {string|number} value 金额
 * @returns {string} 格式化后的文本；金额不是数字时返回空字符串
 */
function money(currency, value) {
	const amount = Number(value);
	if (!Number.isFinite(amount)) return "";
	const symbol = SYMBOLS[currency];
	return symbol ? `${symbol}${amount.toFixed(2)}` : `${amount.toFixed(2)} ${currency}`;
}

/**
 * 各家查余额的接口。只收录有公开文档的；想再支持一家，在这里加一项，read 把返回的 JSON 变成一段文字。
 * DeepSeek：GET /user/balance，返回 { is_available, balance_infos: [{ currency, total_balance, ... }] }。
 */
const SOURCES = {
	deepseek: {
		url: "https://api.deepseek.com/user/balance",
		read(json) {
			const text = (json.balance_infos ?? [])
				.map(info => money(info.currency, info.total_balance))
				.filter(Boolean)
				.join(" / ");
			return text && json.is_available === false ? `${text}（余额不足）` : text;
		},
	},
};

/**
 * 密钥的指纹，用来判断缓存的余额是不是这把密钥的。只存指纹，不存密钥本身。
 * @param {string} key 密钥
 * @returns {string} 十六进制指纹
 */
function fingerprint(key) {
	let hash = 5381;
	for (let i = 0; i < key.length; i++) hash = ((hash << 5) + hash + key.charCodeAt(i)) | 0;
	return (hash >>> 0).toString(16);
}

/** 缓存的余额属于哪个账号：服务商 + 密钥指纹 */
const balanceId = cfg => `${cfg.provider}:${fingerprint(cfg.key)}`;

/**
 * 这家服务商能不能查余额。
 * @param {{provider:string}} cfg resolveConfig 的成功结果
 * @returns {boolean} 能查返回 true
 */
export const supportsBalance = cfg => Object.hasOwn(SOURCES, cfg.provider);

/**
 * 只读缓存里的余额，不发请求。
 * @param {object} cfg resolveConfig 的成功结果
 * @returns {string|undefined} 缓存的余额文本；这家不支持、没有缓存、或缓存是别的密钥的，都是 undefined
 */
export function cachedBalance(cfg) {
	if (!supportsBalance(cfg) || !cfg.key) return undefined;
	const saved = readState().balance;
	return saved?.id === balanceId(cfg) ? saved.text : undefined;
}

/**
 * 查询余额，带缓存；查不到时不报错，退回上一次的结果或返回 undefined。
 * @param {object} cfg resolveConfig 的成功结果
 * @param {{force?:boolean,timeout?:number}} [options] force 为 true 时忽略缓存；timeout 是请求超时（秒）
 * @returns {Promise<string|undefined>} 如 ¥110.00；这家不支持或查不到时为 undefined
 */
export async function getBalance(cfg, { force = false, timeout = 5 } = {}) {
	if (!supportsBalance(cfg) || !cfg.key) return undefined;
	const source = SOURCES[cfg.provider];
	const id = balanceId(cfg);
	const saved = readState().balance;
	const cached = saved?.id === id ? saved : undefined;
	if (cached && !force && Date.now() - cached.t < TTL) return cached.text;
	try {
		const response = await fetch({
			url: source.url,
			method: "GET",
			headers: { Authorization: `Bearer ${cfg.key}`, Accept: "application/json", "User-Agent": USER_AGENT },
			timeout,
			...(cfg.policy && { policy: cfg.policy }),
		});
		if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
		const text = source.read(JSON.parse(response.body));
		if (!text) throw new Error("返回里没有余额");
		saveBalance({ id, text });
		return text;
	} catch (error) {
		log.warn(`查询余额失败：${failureText(error)}`);
		return cached?.text;
	}
}
