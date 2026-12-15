import { ENTRY_ID, SETTINGS_URL } from "../../function/entry.mjs";

// 我的页：删 banner 列表区，清空「芒好玩游戏记录」卡片里的游戏列表
export function meBanner(o) {
  const list = o?.data?.list;
  if (!Array.isArray(list)) return false;
  const kept = list.filter(m => !m || m.moduleType !== 6);
  let hit = kept.length !== list.length;
  if (hit) o.data.list = kept;
  for (const m of kept) {
    for (const it of Array.isArray(m?.data) ? m.data : []) {
      for (const x of Array.isArray(it?.list) ? it.list : []) {
        if (x && x.gamePlayList !== undefined) { delete x.gamePlayList; hit = true; }
      }
    }
  }
  return hit;
}

// 我的页：辅助功能区末尾加「去广告设置」（照最后一项复制）
export function meEntry(o) {
  const list = o?.data?.list;
  if (!Array.isArray(list)) return false;
  const group = list.find(m => m && m.moduleType === 1500 && Array.isArray(m.data) && m.data.length);
  if (!group) return false;
  group.data = group.data.filter(it => it.id !== ENTRY_ID);
  const t = group.data[group.data.length - 1];
  group.data.push({
    ...t,
    id: ENTRY_ID,
    title: "去广告设置",
    jumpUrl: `imgotv://webview?url=${encodeURIComponent(SETTINGS_URL)}`,
    rpt: `id=${ENTRY_ID}&pid=${t.pid}&title=去广告设置&api=v4`
  });
  return true;
}
