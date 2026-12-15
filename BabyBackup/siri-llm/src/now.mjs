/**
 * 「当前时间」说明。模型自己不知道今天几号：
 * 官方接口（Claude、GPT、Grok、DeepSeek……）完全不带日期，有的中转带的是服务器所在地的时间，
 * 对中国用户来说凌晨会差一天。所以每次请求都把手机上的本地日期、星期、时间、时区附在系统提示词最后，
 * 能算出农历的环境里再附上农历日期。
 */

const pad = n => String(n).padStart(2, "0");
const WEEKDAYS = "日一二三四五六";

/**
 * 农历日的叫法：初一 … 初十、十一 … 十九、二十、廿一 … 廿九、三十。
 * @param {number} day 农历的第几天（1 到 30）
 * @returns {string} 如「廿七」
 */
export function lunarDayName(day) {
	if (day === 10) return "初十";
	if (day === 20) return "二十";
	if (day === 30) return "三十";
	return ["初", "十", "廿"][Math.floor(day / 10)] + "一二三四五六七八九"[(day % 10) - 1];
}

/**
 * 用系统自带的中国农历算出农历日期；环境不支持时返回空字符串（绝不退回成公历日期冒充农历）。
 * @param {Date} date 日期
 * @param {typeof Intl|null} intl 国际化接口，测试时可以传入替身
 * @returns {string} 如「丙午年九月廿七」
 */
function lunarText(date, intl) {
	try {
		const format = new intl.DateTimeFormat("zh-CN-u-ca-chinese", { year: "numeric", month: "long", day: "numeric" });
		if (format.resolvedOptions().calendar !== "chinese") return "";
		const parts = Object.fromEntries(format.formatToParts(date).map(part => [part.type, part.value]));
		const day = Number.parseInt(parts.day, 10);
		return parts.yearName && parts.month && day >= 1 && day <= 30 ? `${parts.yearName}年${parts.month}${lunarDayName(day)}` : "";
	} catch {
		return "";
	}
}

/**
 * 时区的名字，如 Asia/Shanghai；取不到时返回空字符串。
 * @param {typeof Intl|null} intl 国际化接口
 * @returns {string} 时区名
 */
function timeZoneName(intl) {
	try {
		return intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
	} catch {
		return "";
	}
}

/**
 * 生成「当前时间：……」这一行，附在系统提示词最后。
 * @param {Date} [date] 当前时间，测试时可以传入
 * @param {typeof Intl|null} [intl] 国际化接口，测试时可以传入替身（传 null 表示环境里没有；不传就用系统自带的）
 * @returns {string} 如「当前时间：2026年11月5日 星期四 08:22（UTC+8，Asia/Shanghai），农历丙午年九月廿七。」
 */
export function describeNow(date = new Date(), intl = globalThis.Intl) {
	const offset = -date.getTimezoneOffset();
	const minutes = Math.abs(offset) % 60;
	const utc = `UTC${offset >= 0 ? "+" : "-"}${Math.floor(Math.abs(offset) / 60)}${minutes ? `:${pad(minutes)}` : ""}`;
	const zone = [utc, timeZoneName(intl)].filter(Boolean).join("，");
	const lunar = lunarText(date, intl);
	return `当前时间：${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 星期${WEEKDAYS[date.getDay()]} ${pad(date.getHours())}:${pad(date.getMinutes())}（${zone}）${lunar ? `，农历${lunar}` : ""}。`;
}
