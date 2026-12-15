import { patch } from "../../function/json.mjs";

// layer/conf + layer/confv2：运营弹窗
export function layerConf(o) {
  const d = o?.data;
  if (!d || typeof d !== "object") return false;
  let hit = false;
  if (Array.isArray(d.layer) && d.layer.length) { d.layer = []; hit = true; }
  if (Array.isArray(d.layer_list) && d.layer_list.length) { d.layer_list = []; hit = true; }
  return hit;
}

// floor/detail + second/floor：下拉二楼
export function floorOff(o) {
  const d = o?.data;
  if (!d || typeof d !== "object") return false;
  if ("masterSwitch" in d) {
    return patch(d, {
      masterSwitch: 2, guideSwitch: 2, moduleDatas: null,
      transitionImg: "", secondFloorName: "", jumpUrl: "",
      startTime: 0, endTime: 0, frequency: 0, showTimes: 0
    });
  }
  return patch(d, { switchFlag: 0, adSwitchFlag: 0 });
}

// pullReleaseInfo：首页功能投放（左下角「芒果卡」挂件）；置空数组，null 是其他入口请求里的占位
export function boomHome(o) {
  const d = o?.data;
  if (!d || !Array.isArray(d.featureHomePageReleases) || !d.featureHomePageReleases.length) return false;
  d.featureHomePageReleases = [];
  return true;
}

// dynamic_entry：会员推广入口，data 置空
export function vipEntry(o) {
  if (!o || o.data === undefined) return false;
  const empty = Array.isArray(o.data) ? !o.data.length : !Object.keys(o.data || {}).length;
  if (empty) return false;
  o.data = Array.isArray(o.data) ? [] : {};
  return true;
}
