// 路由：re 匹配 URL，key 是设置开关，type 是 body 类型（json / text）；同一个 URL 命中多条时一起处理
import { agentOff, aiApps, aiEntry } from "./ai.mjs";
import { adConfig, bootAd, channelAd, vastAd } from "./ad.mjs";
import { meBanner, meEntry } from "./me.mjs";
import { boomHome, floorOff, layerConf, vipEntry } from "./popup.mjs";
import { shopBanner, shopTab, vodShop } from "./shop.mjs";

export const ROUTES = [
  { re: /^https?:\/\/mobile\.da\.mgtv\.com\/json\/app\/bdboot/, key: "BOOT", type: "json", fn: bootAd },
  { re: /^https?:\/\/mobile\.da\.mgtv\.com\/creative\/list/, key: "BOOT", type: "json", fn: bootAd },
  { re: /^https?:\/\/mobile\.da\.mgtv\.com\/(?:m\/(?:page|bdpage)|app\/el|channel\/rprain)/, key: "PAGE", type: "text", fn: vastAd },
  { re: /^https?:\/\/mobile\.da\.mgtv\.com\/app\/(?:player|barrage|progress)/, key: "PLAYER", type: "text", fn: vastAd },
  { re: /^https?:\/\/mobile\.api\.mgtv\.com\/mobile\/(?:getConfig|config)(?:[?/]|$)/, key: "CONFIG", type: "json", fn: adConfig },
  { re: /^https?:\/\/mobile\.api\.mgtv\.com\/mobile\/config(?:[?/]|$)/, key: "AGENT", type: "json", fn: agentOff },
  { re: /^https?:\/\/mobile\.api\.mgtv\.com\/mobile\/config(?:[?/]|$)/, key: "SHOPTAB", type: "json", fn: shopTab },
  { re: /^https?:\/\/mobile-thor\.api\.mgtv\.com\/v1\/vod\/info/, key: "SHOPMOD", type: "json", fn: vodShop },
  { re: /^https?:\/\/recom\.api\.mgtv\.com\/xyt\/banner/, key: "SHOPMOD", type: "json", fn: shopBanner },
  { re: /^https?:\/\/dc2?\.bz\.mgtv\.com\/dynamic\/v1\/channel\/ads/, key: "CHANNEL", type: "json", fn: channelAd },
  { re: /^https?:\/\/pianku\.api\.mgtv\.com\/rider\/list\/mobile\//, key: "CHANNEL", type: "json", fn: channelAd },
  { re: /^https?:\/\/layer\.bz\.mgtv\.com\/layer\/conf(?:v2)?(?:[?/]|$)/, key: "LAYER", type: "json", fn: layerConf },
  { re: /^https?:\/\/floor\.bz\.mgtv\.com\/floor\/detail/, key: "FLOOR", type: "json", fn: floorOff },
  { re: /^https?:\/\/damang\.api\.mgtv\.com\/drop\/down\/second\/floor/, key: "FLOOR", type: "json", fn: floorOff },
  { re: /^https?:\/\/vip\.bz\.mgtv\.com\/client\/dynamic_entry/, key: "VIPENTRY", type: "json", fn: vipEntry },
  { re: /^https?:\/\/hb-boom\.api\.mgtv\.com\/release\/pullReleaseInfo/, key: "PENDANT", type: "json", fn: boomHome },
  { re: /^https?:\/\/hb-airender\.api\.mgtv\.com\/api\/v1\/ai-app\/vod\/apps/, key: "AIPLAY", type: "json", fn: aiApps },
  { re: /^https?:\/\/hb-airender\.api\.mgtv\.com\/api\/v1\/ai-app\/vod\/participants/, key: "AIPLAY", type: "json", fn: aiEntry },
  { re: /^https?:\/\/me\.bz\.mgtv\.com\/v4\/module\/list/, key: "MEBANNER", type: "json", fn: meBanner },
  { re: /^https?:\/\/me\.bz\.mgtv\.com\/v4\/module\/list/, key: "ENTRY", type: "json", fn: meEntry }
];
