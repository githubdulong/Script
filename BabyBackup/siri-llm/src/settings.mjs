import { parseArgument } from "./config.mjs";
import { parseCustomName, parseIds } from "./custom.mjs";
import { Storage } from "./deps.mjs";

/**
 * 设置面板里保存的设置。键名和模块参数同名，值都是文字。
 * 面板里保存过的项优先于模块参数；没保存过的项仍然用模块参数。
 * 不同脚本之间要共享数据，必须用同一个显式键名（Surge 的限制），和 src/state.mjs 一样。
 */
const KEY = "SiriLLMSettings";

/**
 * 读出面板里保存的设置。
 * @returns {Record<string, string>} 名称 → 值；没有保存过时是空对象
 */
export function readSettings() {
	const saved = Storage.getItem(KEY, {});
	if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
	return Object.fromEntries(Object.entries(saved).filter(([, value]) => typeof value === "string"));
}

/**
 * 当前生效的参数：模块参数，再用面板里保存的设置盖在上面。所有脚本都从这里取配置。
 * @returns {Record<string, string>} 交给 resolveConfig 的参数
 */
export const loadArgs = () => ({ ...parseArgument(globalThis.$argument), ...readSettings() });

/**
 * 保存设置（调用前要先用 normalizeValues 校验）。
 * @param {{set?:Record<string,string>,remove?:string[]}} change set 里的项写入；remove 里的项删掉，删掉之后这一项重新用模块参数
 * @returns {Record<string, string>} 保存后的全部设置
 */
export function saveSettings({ set = {}, remove = [] } = {}) {
	const next = { ...readSettings(), ...set };
	for (const name of remove) delete next[name];
	pruneCustom(next);
	if (Object.keys(next).length > 0) Storage.setItem(KEY, next);
	else Storage.removeItem(KEY);
	return next;
}

/**
 * 清掉不属于任何自定义服务商的残留：编号清单 CustomIds 里已经没有的那些，它们的设置项也一起删掉（删除服务商就是改编号清单）。
 * 编号清单空了就整项删掉。
 * @param {Record<string, string>} settings 要整理的设置（直接修改）
 */
function pruneCustom(settings) {
	const ids = new Set(parseIds(settings.CustomIds));
	if (ids.size === 0) delete settings.CustomIds;
	for (const name of Object.keys(settings)) {
		const parsed = parseCustomName(name);
		if (parsed && !ids.has(parsed.id)) delete settings[name];
	}
}

/**
 * 清掉面板里保存的设置，之后用模块参数。
 * @param {{keepCustom?:boolean}} [options] keepCustom 为 true 时保留自定义服务商（它们不是对模块参数的改动，没有模块参数可以退回，删掉就丢了）
 */
export function clearSettings({ keepCustom = false } = {}) {
	const kept = keepCustom ? Object.entries(readSettings()).filter(([name]) => name === "CustomIds" || parseCustomName(name)) : [];
	if (kept.length > 0) Storage.setItem(KEY, Object.fromEntries(kept));
	else Storage.removeItem(KEY);
}
