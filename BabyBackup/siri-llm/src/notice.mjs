import { NOTICE_ID, NOTICE_KEY, REPO_URL } from "./notice-info.mjs";
import { Storage } from "./deps.mjs";
import { log } from "./log.mjs";
import { notify } from "./notify.mjs";

/**
 * 弹一次「项目已迁移」的通知，点开是新仓库；弹过的设备不再弹。
 * 标记写不进存储就不弹，免得每次都弹；出任何问题只记一条警告，不影响脚本。
 */
export function announceMove() {
	try {
		if (Storage.getItem(NOTICE_KEY) === NOTICE_ID) return;
		if (!Storage.setItem(NOTICE_KEY, NOTICE_ID)) return;
		notify("Siri 大模型", "脚本已迁移到新的组织仓库", `自 12 月 16 日起，更新和维护都在 ${REPO_URL.replace("https://", "")}。\n点击这条通知打开。`, REPO_URL);
	} catch (error) {
		log.warn(`迁移通知没弹出：${error?.message ?? error}`);
	}
}
