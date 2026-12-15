import { setFlag } from "../../function/json.mjs";

// mobile/config：底部「周边」Tab（小芒电商）
export function shopTab(o) {
  const d = o?.data;
  return d && typeof d === "object" ? setFlag(d, "XmsellSwitch", false) : false;
}

// vod/info：删「周边大放送」模块（dataType 601）
export function vodShop(o) {
  const ms = o?.data?.template?.modules;
  if (!Array.isArray(ms)) return false;
  const kept = ms.filter(m => !m || m.dataType !== 601);
  if (kept.length === ms.length) return false;
  o.data.template.modules = kept;
  return true;
}

// xyt/banner：服务器自己的空形态 data: null
export function shopBanner(o) {
  if (!o || o.data === null || o.data === undefined) return false;
  o.data = null;
  return true;
}
