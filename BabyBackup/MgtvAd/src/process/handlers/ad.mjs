import { Console } from "@nsnanocat/util";
import { patch } from "../../function/json.mjs";
import { stripVastAds } from "../../function/vast.mjs";

// bdboot：data 置空；creative/list：数组清空
export function bootAd(o) {
  if (Array.isArray(o)) {
    if (!o.length) return false;
    o.length = 0;
    return true;
  }
  if (!o?.data || typeof o.data !== "object" || !Object.keys(o.data).length) return false;
  o.data = {};
  return true;
}

// VAST（文本）：删所有 <Ad>，无广告返回 null
export function vastAd(body) {
  if (!body.trimStart().startsWith("<VAST")) return null;
  const { body: out, count } = stripVastAds(body);
  Console.debug(`[MGTV] VAST 去除 ${count} 条`);
  return count ? out : null;
}

// mobile/getConfig + mobile/config：服务端广告开关
export function adConfig(o) {
  const d = o?.data;
  if (!d || typeof d !== "object") return false;
  const a = d.adModule && typeof d.adModule === "object" ? patch(d.adModule, { useADSdk: 0 }) : false;
  const b = patch(d, { dc_adConfig: "0", relative_ads: "0", progress_bar_ad_switch: "0", playview_box_ad_switch: "0" });
  return a || b;
}

export function channelAd(o) {
  const d = o?.data;
  if (!d || typeof d !== "object") return false;
  if (d.ad) { delete d.ad; return true; } // channel/ads：悬浮广告位
  if (Array.isArray(d.advs) && d.advs.length) { d.advs = []; return true; } // 片库广告位
  return false;
}
