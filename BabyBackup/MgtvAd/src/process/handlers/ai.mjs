import { patch } from "../../function/json.mjs";

// vod/apps：热门作品
export function aiApps(o) {
  const d = o?.data;
  if (!d || !Array.isArray(d.hotWorks) || !d.hotWorks.length) return false;
  d.hotWorks = [];
  return true;
}

// vod/participants：AI玩空间入口
export function aiEntry(o) {
  const d = o?.data;
  if (!d || typeof d !== "object") return false;
  const a = patch(d, { fixedEntrySwitch: 0, recommendCardEntrySwitch: 0, verticalEntrySwitch: 0 });
  if (!Array.isArray(d.participants) || !d.participants.length) return a;
  d.participants = [];
  return true;
}

// mobile/config：mg_agent_switch 是 JSON 字符串
export function agentOff(o) {
  const d = o?.data;
  if (!d || typeof d.mg_agent_switch !== "string") return false;
  let s;
  try { s = JSON.parse(d.mg_agent_switch); } catch { return false; }
  if (!s || typeof s !== "object") return false;
  if (!patch(s, { enable: 0, state: 0, mobile: 0, proactive: 0, bubbleInPlayer: 0, bubbleNotInPlayer: 0 })) return false;
  d.mg_agent_switch = JSON.stringify(s);
  return true;
}
