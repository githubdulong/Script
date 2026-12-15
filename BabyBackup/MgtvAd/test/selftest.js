// 自测：node test/selftest.js [抓包目录]（目录不存在则跳过回放）
import { store } from "./setup.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import database from "../src/database.mjs";
import { ENTRY_ID, SETTINGS_URL } from "../src/function/entry.mjs";
import setENV, { toFlag } from "../src/function/setENV.mjs";
import { stripVastAds } from "../src/function/vast.mjs";
import { ROUTES } from "../src/process/handlers/index.mjs";
import { rewrite as handle } from "../src/process/Response.mjs";
import { SettingsPage } from "../src/process/settingsPage.mjs";
import { GROUPS } from "../src/process/settingsView.mjs";
import { ticketReplace } from "../src/process/handlers/video.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const queue = [];
const t = (name, fn) => queue.push([name, fn]);
const KEYS = Object.keys(database);
const ALL_ON = Object.fromEntries(KEYS.map(k => [k, 1]));
const only = k => ({ ...Object.fromEntries(KEYS.map(x => [x, 0])), [k]: 1 });
const AD_TAG = /<\/?Ad(?=[\s>/])/g;

t("VAST 嵌套 Ad 整块删除", () => {
  const r = stripVastAds('<VAST><Ad id="1"><InLine><Ad id="2"/></InLine></Ad><Extensions><Ads></Ads></Extensions></VAST>');
  assert.equal(r.body, "<VAST><Extensions><Ads></Ads></Extensions></VAST>");
  assert.equal(r.count, 1);
});
t("VAST 自闭合 Ad", () => {
  const r = stripVastAds('<VAST><Ad id="1"/><Ad id="2"></Ad><X/></VAST>');
  assert.equal(r.body, "<VAST><X/></VAST>");
  assert.equal(r.count, 2);
});
t("不碰 <Ads> / <AdSystem> / <AdTitle>", () => {
  const s = "<VAST><Extensions><Ads></Ads><AdSystem>x</AdSystem><AdTitle>y</AdTitle></Extensions></VAST>";
  assert.deepEqual(stripVastAds(s), { body: s, count: 0 });
});
t("CDATA 里的 <Ad> 文本不参与匹配", () => {
  const s = '<VAST><Ad id="1"><U><![CDATA[http://x/?a=<Ad>&b=</Ad>]]></U></Ad><K/></VAST>';
  assert.equal(stripVastAds(s).body, "<VAST><K/></VAST>");
});
t("<Ads> 里的 Ad 也删，保留 <Ads></Ads>", () => {
  const r = stripVastAds('<VAST><Extensions><Ads><Ad id="1"></Ad><Ad id="2"></Ad></Ads></Extensions></VAST>');
  assert.equal(r.body, "<VAST><Extensions><Ads></Ads></Extensions></VAST>");
});
t("未闭合的 Ad 原样保留", () => {
  const s = '<VAST><Ad id="1"><InLine></VAST>';
  assert.equal(stripVastAds(s).body, s);
});
t("无广告响应不改（返回 null）", () => {
  assert.equal(handle("https://mobile.da.mgtv.com/m/page", '<VAST version="3.0"><Extensions><Ads></Ads></Extensions></VAST>', ALL_ON), null);
});
t("开关关闭 / 无匹配 / 空 body 都返回 null", () => {
  const u = "https://mobile.da.mgtv.com/m/page";
  const b = '<VAST><Ad id="1"></Ad></VAST>';
  assert.equal(handle(u, b, { ...ALL_ON, PAGE: 0 }), null);
  assert.equal(handle("https://example.com/m/page", b, ALL_ON), null);
  assert.equal(handle(u, "", ALL_ON), null);
  assert.equal(handle(u, undefined, ALL_ON), null);
});
t("非 JSON / 非 VAST 内容不改", () => {
  assert.equal(handle("https://dc.bz.mgtv.com/dynamic/v1/channel/ads", "<html>", ALL_ON), null);
  assert.equal(handle("https://mobile.da.mgtv.com/m/page", '{"a":1}', ALL_ON), null);
});
t("JSONP 外壳保留", () => {
  const u = "https://vip.bz.mgtv.com/client/dynamic_entry?x=1";
  assert.equal(handle(u, 'jsonp_1_2({"status": "200", "msg": "", "data": {"creativity_id": 1}})', ALL_ON), 'jsonp_1_2({"status":"200","msg":"","data":{}})');
  assert.equal(handle(u, 'cb({"status":"200","data":[{"a":1}]});', ALL_ON), 'cb({"status":"200","data":[]});');
});
t("会员入口 data 已空则不改", () => {
  assert.equal(handle("https://vip.bz.mgtv.com/client/dynamic_entry", '{"status":"200","msg":"","data":{}}', ALL_ON), null);
});
t("频道广告位只删 data.ad，保留 politics", () => {
  const out = handle("https://dc.bz.mgtv.com/dynamic/v1/channel/ads?type=5", '{"code":200,"data":{"politics":{"a":1},"ad":{"b":2}}}', ALL_ON);
  assert.deepEqual(JSON.parse(out), { code: 200, data: { politics: { a: 1 } } });
});
t("片库 advs 清空，hitDocs 保留", () => {
  const out = handle("https://pianku.api.mgtv.com/rider/list/mobile/v4?x=1", '{"data":{"advs":[{"id":"1"}],"hitDocs":[{"clipId":"9"}]}}', ALL_ON);
  assert.deepEqual(JSON.parse(out), { data: { advs: [], hitDocs: [{ clipId: "9" }] } });
});
t("开屏：data 置空，其余字段保留", () => {
  const out = handle("https://mobile.da.mgtv.com/json/app/bdboot", '{"data":{"type":3,"url":"sdk://x"},"roll_time":120,"success":"1"}', ALL_ON);
  assert.deepEqual(JSON.parse(out), { data: {}, roll_time: 120, success: "1" });
});
t("素材预加载 creative/list → []", () => {
  assert.equal(handle("https://mobile.da.mgtv.com/creative/list", '[{"addr":"x"}]', ALL_ON), "[]");
  assert.equal(handle("https://mobile.da.mgtv.com/creative/list", "[]", ALL_ON), null);
});
t("广告开关配置：getConfig 与 config", () => {
  const a = JSON.parse(handle("https://mobile.api.mgtv.com/mobile/getConfig", '{"data":{"adModule":{"isADCache":0,"useADSdk":1,"videoPPStatus":1},"other":1}}', ALL_ON));
  assert.deepEqual(a.data.adModule, { isADCache: 0, useADSdk: 0, videoPPStatus: 1 });
  assert.equal(a.data.other, 1);
  const c = JSON.parse(handle("https://mobile.api.mgtv.com/mobile/config?code=1", '{"data":{"dc_adConfig":"1","relative_ads":"1","progress_bar_ad_switch":"1","playview_box_ad_switch":"1","keep":"1"}}', ALL_ON));
  assert.deepEqual(c.data, { dc_adConfig: "0", relative_ads: "0", progress_bar_ad_switch: "0", playview_box_ad_switch: "0", keep: "1" });
});
t("mobile/config/play 之类相邻路径不误伤", () => {
  assert.equal(handle("https://mobile.api.mgtv.com/config/play?x=1", '{"data":{"dc_adConfig":"1"}}', ALL_ON), null);
  assert.equal(handle("https://mobile.api.mgtv.com/mobile/configXX", '{"data":{"dc_adConfig":"1"}}', ALL_ON), null);
});
t("运营弹窗 layer / layer_list 清空，sys_layer 保留", () => {
  const a = JSON.parse(handle("https://layer.bz.mgtv.com/layer/conf?a=1", '{"data":{"layer":[{"aid":1}],"sys_layer":[{"aid":2}]}}', ALL_ON));
  assert.deepEqual(a.data, { layer: [], sys_layer: [{ aid: 2 }] });
  const b = JSON.parse(handle("https://layer.bz.mgtv.com/layer/confv2?a=1", '{"data":{"page_layer_num":2,"layer_list":[{"aid":1}]}}', ALL_ON));
  assert.deepEqual(b.data, { page_layer_num: 2, layer_list: [] });
  assert.equal(handle("https://layer.bz.mgtv.com/layer/report?act=pv", '{"data":{"layer":[1]}}', ALL_ON), null);
});
t("二楼：detail 与 second/floor", () => {
  const a = JSON.parse(handle("https://floor.bz.mgtv.com/floor/detail?a=1", '{"data":{"masterSwitch":1,"guideSwitch":1,"moduleDatas":[{"x":1}],"guideDuration":3}}', ALL_ON));
  assert.equal(a.data.masterSwitch, 2); assert.equal(a.data.guideSwitch, 2); assert.equal(a.data.moduleDatas, null); assert.equal(a.data.guideDuration, 3);
  const b = JSON.parse(handle("https://damang.api.mgtv.com/drop/down/second/floor?a=1", '{"data":{"switchFlag":1,"adSwitchFlag":1}}', ALL_ON));
  assert.deepEqual(b.data, { switchFlag: 0, adSwitchFlag: 0 });
});
t("AI 热门作品：hotWorks 清空", () => {
  const out = handle("https://hb-airender.api.mgtv.com/api/v1/ai-app/vod/apps?x=1", '{"code":200,"data":{"hotWorks":[{"appName":"a"}],"k":1}}', ALL_ON);
  assert.deepEqual(JSON.parse(out), { code: 200, data: { hotWorks: [], k: 1 } });
  assert.equal(handle("https://hb-airender.api.mgtv.com/api/v1/ai-app/vod/apps", '{"data":{"hotWorks":[]}}', ALL_ON), null);
});
t("AI 玩空间入口：三个开关置 0，参与者清空", () => {
  const body = '{"data":{"fixedEntrySwitch":1,"recommendCardEntrySwitch":1,"verticalEntrySwitch":1,"participants":[{"uuid":"x"}],"playingText":"30万"}}';
  const out = JSON.parse(handle("https://hb-airender.api.mgtv.com/api/v1/ai-app/vod/participants?x=1", body, ALL_ON));
  assert.deepEqual(out.data, { fixedEntrySwitch: 0, recommendCardEntrySwitch: 0, verticalEntrySwitch: 0, participants: [], playingText: "30万" });
  assert.equal(handle("https://hb-airender.api.mgtv.com/api/v1/ai-app/vod/participants", '{"data":{"fixedEntrySwitch":0,"participants":[]}}', ALL_ON), null);
});
t("AI 悬浮助手：mg_agent_switch 字符串里的开关置 0", () => {
  const inner = '{"enable":1,"state":1,"mobile":1,"proactive":1,"bubbleInPlayer":1,"bubbleNotInPlayer":1,"hovDuration":30}';
  const out = JSON.parse(handle("https://mobile.api.mgtv.com/mobile/config?code=1", JSON.stringify({ data: { mg_agent_switch: inner, other: "1" } }), only("AGENT")));
  assert.deepEqual(JSON.parse(out.data.mg_agent_switch), { enable: 0, state: 0, mobile: 0, proactive: 0, bubbleInPlayer: 0, bubbleNotInPlayer: 0, hovDuration: 30 });
  assert.equal(out.data.other, "1");
  assert.equal(handle("https://mobile.api.mgtv.com/mobile/config", '{"data":{"mg_agent_switch":"not json"}}', ALL_ON), null);
});
t("同一 URL 命中多条路由：config 同时处理广告开关和助手", () => {
  const body = JSON.stringify({ data: { dc_adConfig: "1", mg_agent_switch: '{"enable":1}' } });
  const both = JSON.parse(handle("https://mobile.api.mgtv.com/mobile/config", body, ALL_ON));
  assert.equal(both.data.dc_adConfig, "0"); assert.equal(JSON.parse(both.data.mg_agent_switch).enable, 0);
  const one = JSON.parse(handle("https://mobile.api.mgtv.com/mobile/config", body, { ...ALL_ON, AGENT: 0 }));
  assert.equal(one.data.dc_adConfig, "0"); assert.equal(JSON.parse(one.data.mg_agent_switch).enable, 1);
});
t("底部「周边」Tab：XmsellSwitch 置 0，保持原类型", () => {
  const u = "https://mobile.api.mgtv.com/mobile/config?code=1";
  assert.deepEqual(JSON.parse(handle(u, '{"data":{"XmsellSwitch":"1","keep":"1"}}', only("SHOPTAB"))).data, { XmsellSwitch: "0", keep: "1" });
  assert.equal(JSON.parse(handle(u, '{"data":{"XmsellSwitch":1}}', only("SHOPTAB"))).data.XmsellSwitch, 0);
  assert.equal(handle(u, '{"data":{"XmsellSwitch":"0"}}', only("SHOPTAB")), null);
  assert.equal(handle(u, '{"data":{"other":"1"}}', only("SHOPTAB")), null);
});
t("首页「芒果卡」挂件：featureHomePageReleases 置 []，其余投放不动", () => {
  const u = "https://hb-boom.api.mgtv.com/release/pullReleaseInfo";
  const body = '{"code":0,"data":{"mod":"boom","featureHomePageReleases":[{"id":129,"releaseName":"芒果卡"}],"rubicRelease":{"a":1},"homePageEffectReleases":null}}';
  assert.deepEqual(JSON.parse(handle(u, body, only("PENDANT"))).data, { mod: "boom", featureHomePageReleases: [], rubicRelease: { a: 1 }, homePageEffectReleases: null });
  assert.equal(handle(u, '{"code":0,"data":{"featureHomePageReleases":null}}', only("PENDANT")), null);
  assert.equal(handle(u, '{"code":0,"data":{"featureHomePageReleases":[]}}', only("PENDANT")), null);
  assert.equal(handle(u, '{"code":0,"data":{"rubicRelease":{"a":1}}}', only("PENDANT")), null);
  assert.equal(handle(u, body, { ...ALL_ON, PENDANT: 0 }), null);
  assert.equal(handle("https://hb-boom.api.mgtv.com/other", body, ALL_ON), null);
});
t("底部「周边」标签默认隐藏，其余配置项原样", () => {
  assert.equal(database.SHOPTAB, 1);
  const out = JSON.parse(handle("https://mobile.api.mgtv.com/mobile/config", '{"data":{"XmsellSwitch":"1","damang_duanju_tab":"1"}}', database)).data;
  assert.deepEqual(out, { XmsellSwitch: "0", damang_duanju_tab: "1" });
});
t("播放页「周边大放送」：只删 dataType 601 的模块", () => {
  const body = JSON.stringify({ data: { template: { modules: [{ moduleId: "16", dataType: 202 }, { moduleId: "19", dataType: 601, title: "周边大放送" }, { moduleId: "20", dataType: 301 }] } } });
  const out = JSON.parse(handle("https://mobile-thor.api.mgtv.com/v1/vod/info?x=1", body, only("SHOPMOD")));
  assert.deepEqual(out.data.template.modules.map(m => m.moduleId), ["16", "20"]);
  assert.equal(handle("https://mobile-thor.api.mgtv.com/v1/vod/info", JSON.stringify({ data: { template: { modules: [{ dataType: 202 }] } } }), only("SHOPMOD")), null);
  assert.equal(handle("https://mobile-thor.api.mgtv.com/v1/vod/highlight/list", body, ALL_ON), null);
});
t("周边大放送的内容接口：data 置 null", () => {
  assert.equal(handle("http://recom.api.mgtv.com/xyt/banner?jumpUrl=", '{"code":0,"ok":true,"data":[{"a":1}]}', only("SHOPMOD")), '{"code":0,"ok":true,"data":null}');
  assert.equal(handle("http://recom.api.mgtv.com/xyt/banner", '{"code":0,"data":null}', only("SHOPMOD")), null);
});

const meBody = () => JSON.stringify({
  data: {
    adId: "1",
    list: [
      { id: 1, moduleType: 1000, data: [{ id: 17 }] },
      { id: 7, moduleType: 6, title: "banner列表区", data: [{ id: 386 }] },
      { id: 6, moduleType: 1500, data: [{ id: 15, pid: 6, moduleType: 1500, title: "帮助", imageB: "b", imageD: "d", jumpUrl: "x", rpt: "r", popStyle: {} }] }
    ]
  }
});
const ME = "https://me.bz.mgtv.com/v4/module/list?pos=on";
t("我的页：删 banner 模块，其余模块保留", () => {
  const out = JSON.parse(handle(ME, meBody(), only("MEBANNER")));
  assert.deepEqual(out.data.list.map(m => m.id), [1, 6]);
  assert.equal(handle(ME, JSON.stringify({ data: { list: [{ id: 1, moduleType: 1000 }] } }), only("MEBANNER")), null);
});
const gameBody = () => JSON.stringify({
  data: {
    list: [
      { id: 4, moduleType: 1300, data: [{ id: 50, list: [{ id: 50, moduleType: 14 }, { id: 166, moduleType: 31, title: "芒好玩游戏记录", gamePlayList: [{ appName: "你好星期六" }] }] }, { id: 57, title: "找片广场" }] },
      { id: 1, moduleType: 1000, data: "x" }, null
    ]
  }
});
t("我的页：清掉「芒好玩游戏记录」的游戏列表，卡片和其余内容保留", () => {
  const out = JSON.parse(handle(ME, gameBody(), only("MEBANNER")));
  const card = out.data.list[0].data[0].list[1];
  assert.deepEqual(card, { id: 166, moduleType: 31, title: "芒好玩游戏记录" });
  assert.equal(out.data.list[0].data[0].list[0].id, 50);
  assert.equal(out.data.list[0].data[1].title, "找片广场");
  assert.equal(handle(ME, JSON.stringify(out), only("MEBANNER")), null);
  assert.equal(handle(ME, gameBody(), { ...ALL_ON, MEBANNER: 0 }), null);
});
t("我的页：加入设置入口（复制末项，跳转到设置页）", () => {
  const out = JSON.parse(handle(ME, meBody(), only("ENTRY")));
  const g = out.data.list.find(m => m.moduleType === 1500).data;
  assert.equal(g.length, 2);
  const e = g[1];
  assert.equal(e.id, ENTRY_ID); assert.equal(e.title, "去广告设置"); assert.equal(e.imageB, "b"); assert.equal(e.pid, 6);
  assert.equal(decodeURIComponent(e.jumpUrl.replace("imgotv://webview?url=", "")), SETTINGS_URL);
  assert.equal(out.data.list.length, 3);
});
t("我的页：入口不会重复，关闭开关不加入", () => {
  const once = handle(ME, meBody(), only("ENTRY"));
  const twice = JSON.parse(handle(ME, once, only("ENTRY")));
  assert.equal(twice.data.list.find(m => m.moduleType === 1500).data.filter(i => i.id === ENTRY_ID).length, 1);
  assert.equal(handle(ME, meBody(), { ...ALL_ON, ENTRY: 0, MEBANNER: 0 }), null);
});
t("我的页：没有辅助功能区就不加入", () => {
  assert.equal(handle(ME, JSON.stringify({ data: { list: [{ id: 1, moduleType: 1000, data: [] }] } }), only("ENTRY")), null);
});

const page = (p, headers) => SettingsPage({ url: `https://mobile.api.mgtv.com${p}`, headers: headers ?? {} });
const FIELD_KEYS = GROUPS.flatMap(g => g.items.map(([k]) => k));
t("设置页：列出全部开关，不含设置入口开关", async () => {
  store.clear();
  const r = await page("/mgtv-ad-settings");
  assert.equal(r.status, 200);
  for (const k of FIELD_KEYS) {
    if (typeof database[k] === "string") assert.ok(r.body.includes(`data-k="${k}"`), k);
    else assert.ok(r.body.includes(`data-k="${k}"${database[k] === 1 ? " checked" : ""}>`), k);
  }
  assert.ok(!r.body.includes('data-k="ENTRY"'));
  assert.deepEqual([...FIELD_KEYS].sort(), KEYS.filter(k => k !== "ENTRY").sort());
});
t("设置页：按存储的值勾选", async () => {
  store.clear();
  store.set("mgtv_BOOT", "0");
  const r = await page("/mgtv-ad-settings");
  assert.ok(r.body.includes('data-k="BOOT">'));
  assert.ok(r.body.includes('data-k="PAGE" checked>'));
  store.clear();
});
t("设置页：写入需要 x-mgtv 头，参数非法被拒", async () => {
  store.clear();
  assert.equal((await page("/mgtv-ad-settings/set?k=BOOT&v=0")).status, 403);
  const h = { "X-Mgtv": "1" };
  assert.equal((await page("/mgtv-ad-settings/set?k=NOPE&v=0", h)).status, 400);
  assert.equal((await page("/mgtv-ad-settings/set?k=ENTRY&v=0", h)).status, 400);
  assert.equal((await page("/mgtv-ad-settings/set?k=BOOT&v=2", h)).status, 400);
  assert.equal(store.size, 0);
});
t("设置页：保存、读取、恢复默认", async () => {
  store.clear();
  const h = { "x-mgtv": "1" };
  const r = await page("/mgtv-ad-settings/set?k=BOOT&v=0", h);
  assert.equal(r.status, 200); assert.equal(JSON.parse(r.body).ok, true);
  assert.equal(store.get("mgtv_BOOT"), "0");
  assert.equal(setENV(database, {}).BOOT, 0);
  await page("/mgtv-ad-settings/set?k=PAGE&v=0", h);
  assert.equal((await page("/mgtv-ad-settings/reset", h)).status, 200);
  assert.equal(store.size, 0);
  assert.equal(setENV(database, {}).BOOT, 1);
  assert.equal((await page("/mgtv-ad-settings/other", h)).status, 404);
});
t("设置合并：默认值 → $argument → BoxJS，BoxJS 最高", () => {
  store.clear();
  assert.deepEqual(setENV(database, {}), { ...database });
  const a = setENV(database, { BOOT: "0", PAGE: "{PAGE}", PLAYER: false, CONFIG: "true" });
  assert.deepEqual([a.BOOT, a.PAGE, a.PLAYER, a.CONFIG], [0, 1, 0, 1]);
  store.set("mgtv_BOOT", "1");
  store.set("mgtv_CONFIG", 0);
  const b = setENV(database, { BOOT: "0", CONFIG: "1" });
  assert.deepEqual([b.BOOT, b.CONFIG], [1, 0]);
  store.set("mgtv_BOOT", "");
  assert.equal(setENV(database, { BOOT: "0" }).BOOT, 0);
  store.clear();
});
t("toFlag：占位符、布尔字符串、无效值", () => {
  assert.equal(toFlag("{BOOT}", 1), 1);
  assert.equal(toFlag("false", 1), 0);
  assert.equal(toFlag("true", 0), 1);
  assert.equal(toFlag(false, 1), 0);
  assert.equal(toFlag(0, 1), 0);
  assert.equal(toFlag("", 0), 0);
  assert.equal(toFlag("abc", 1), 1);
});
t("路由表里每个开关键都在默认设置里", () => {
  for (const r of ROUTES) assert.ok(r.key in database, r.key);
  // 字符串键（TICKET）走请求阶段，不在响应路由里
  const reqKeys = new Set(KEYS.filter(k => typeof database[k] === "string"));
  const routeKeys = [...new Set(ROUTES.map(r => r.key))].sort();
  assert.deepEqual(routeKeys, KEYS.filter(k => !reqKeys.has(k)).sort());
});
t("TICKET：替换已有参数，保留原始大小写", () => {
  const url = "https://mobile-stream.api.mgtv.com/v1/video/source?videoId=1&ticket=aabbccddeeff00112233445566778899&playType=1";
  const lower = "00112233445566778899aabbccddeeff";
  const upper = "0123456789ABCDEF0123456789ABCDEF";
  const r1 = ticketReplace(url, lower);
  assert.ok(r1 && r1.includes(`ticket=${lower}`));
  assert.ok(!r1.includes("aabbccddeeff001122334455667788"));
  const r2 = ticketReplace(url, upper);
  assert.ok(r2 && r2.includes(`ticket=${upper}`));
});
t("TICKET：留空 / null 返回 null", () => {
  const url = "https://mobile-stream.api.mgtv.com/v1/video/source?ticket=aabb1234567890abcdef1234567890ab";
  assert.equal(ticketReplace(url, ""), null);
  assert.equal(ticketReplace(url, null), null);
});
t("TICKET：无效格式返回 null", () => {
  const url = "https://mobile-stream.api.mgtv.com/v1/video/source?ticket=aabb1234567890abcdef1234567890ab";
  assert.equal(ticketReplace(url, "invalid"), null);
  assert.equal(ticketReplace(url, "aabb1234"), null);
});
t("TICKET：URL 里没有 ticket 参数不加不报错", () => {
  const url = "https://mobile-stream.api.mgtv.com/v1/video/source?videoId=123";
  assert.equal(ticketReplace(url, "00112233445566778899aabbccddeeff"), null);
});

const dir = path.resolve(process.argv[2] || path.join(here, "../../api-captures/2026-11-29-182802"));
if (!fs.existsSync(path.join(dir, "requests.jsonl"))) {
  console.log(`（跳过回放：找不到 ${dir}）`);
} else {
  const rows = fs.readFileSync(path.join(dir, "requests.jsonl"), "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
  const read = b => {
    let buf = fs.readFileSync(path.join(dir, b.file));
    try { if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch { /* 截断的 gzip 当原文 */ }
    return buf.toString("utf8");
  };
  const paths = (o, p = "", acc = {}) => {
    if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) paths(v, `${p}.${k}`, acc);
    else acc[p] = o;
    return acc;
  };
  // 允许变化的路径
  const ALLOWED = {
    BOOT: /^(\.data|\.\d+)(\.|$)/,
    CONFIG: /^\.data\.(adModule\.useADSdk|dc_adConfig|relative_ads|progress_bar_ad_switch|playview_box_ad_switch)$/,
    AGENT: /^\.data\.mg_agent_switch$/,
    CHANNEL: /^\.data\.(ad|advs)(\.|$)/,
    LAYER: /^\.data\.(layer|layer_list)(\.|$)/,
    FLOOR: /^\.data\.(moduleDatas(\.|$)|(masterSwitch|guideSwitch|transitionImg|secondFloorName|jumpUrl|startTime|endTime|frequency|showTimes|switchFlag|adSwitchFlag)$)/,
    VIPENTRY: /^\.data(\.|$)/,
    AIPLAY: /^\.data\.(hotWorks|participants|fixedEntrySwitch|recommendCardEntrySwitch|verticalEntrySwitch)(\.|$)/,
    MEBANNER: /^\.data\.list(\.|$)/,
    ENTRY: /^\.data\.list(\.|$)/,
    SHOPTAB: /^\.data\.XmsellSwitch$/,
    PENDANT: /^\.data\.featureHomePageReleases(\.|$)/,
    SHOPMOD: /^\.data(\.template\.modules(\.|$)|$)/
  };
  const unwrap = x => { const w = /^\s*[\w$.]+\(([\s\S]*)\)\s*;?\s*$/.exec(x); return JSON.parse(w ? w[1] : x); };
  const stat = {};
  for (const r of rows) {
    if (!r.responseBody || !r.responseBody.file) continue;
    const keys = [...new Set(ROUTES.filter(x => x.re.test(r.url)).map(x => x.key))];
    if (!keys.length) continue;
    const body = read(r.responseBody);
    for (const key of keys) {
      const out = handle(r.url, body, only(key));
      const s = (stat[key] ||= { total: 0, changed: 0 });
      s.total++;
      if (out === null) continue;
      s.changed++;
      t(`回放 ${key} ${r.id} ${new URL(r.url).pathname}`, () => {
        if (key === "PAGE" || key === "PLAYER") {
          assert.equal((out.match(AD_TAG) || []).length, 0, "仍有 <Ad>");
          assert.ok(out.length < body.length);
          assert.ok(out.startsWith("<VAST") && out.trimEnd().endsWith("</VAST>"), "VAST 外壳被破坏");
          assert.ok(out.includes("<Extensions>") && out.includes("</Extensions>"), "缺少 Extensions");
          const flat = out.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
          const open = (flat.match(/<[A-Za-z][^>/]*[^/]?>/g) || []).length;
          const close = (flat.match(/<\/[A-Za-z]+>/g) || []).length;
          assert.equal(open, close, `标签不平衡 ${open}/${close}`);
          return;
        }
        const a = paths(unwrap(body)), b = paths(unwrap(out));
        const changed = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]);
        assert.ok(changed.length > 0, "没有任何变化");
        for (const k of changed) assert.ok(ALLOWED[key].test(k), `改到了不该改的路径 ${k}`);
        const j = unwrap(out);
        if (key === "MEBANNER") {
          assert.ok(!j.data.list.some(m => m.moduleType === 6), "banner 仍在");
          assert.ok(!JSON.stringify(j).includes("gamePlayList"), "游戏列表仍在");
        }
        if (key === "ENTRY") assert.equal(j.data.list.flatMap(m => m.data || []).filter(i => i.id === ENTRY_ID).length, 1);
        if (key === "AGENT") assert.equal(JSON.parse(j.data.mg_agent_switch).enable, 0);
        if (key === "SHOPTAB") assert.equal(j.data.XmsellSwitch, "0");
        if (key === "PENDANT") assert.deepEqual(j.data.featureHomePageReleases, []);
        if (key === "SHOPMOD" && j.data.template) assert.ok(!j.data.template.modules.some(m => m.dataType === 601), "周边大放送仍在");
      });
    }
  }
  console.log("\n回放统计（命中 / 实际改写）：");
  for (const [k, v] of Object.entries(stat)) console.log(`  ${k.padEnd(9)} ${v.total} / ${v.changed}`);
}

let pass = 0, fail = 0;
for (const [name, fn] of queue) {
  try { await fn(); pass++; } catch (e) { fail++; console.log(`✗ ${name}\n    ${String(e.message).split("\n")[0]}`); }
}
console.log(`\n${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
