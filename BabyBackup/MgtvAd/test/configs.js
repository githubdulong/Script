// 四端配置一致性：node test/configs.js
import "./setup.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import database from "../src/database.mjs";
import { SETTINGS_URL } from "../src/function/entry.mjs";
import { ROUTES } from "../src/process/handlers/index.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log(`✗ ${name}\n    ${e.message.split("\n")[0]}`); } };
const argKeys = s => (s || "").split("&").filter(Boolean).map(x => x.split("=")[0]);

const sg = read("mgtv.sgmodule"), lp = read("mgtv.lpx"), qx = read("mgtv.quanx.conf"), st = read("mgtv.stoverride");

const sgRules = sg.split("\n").filter(l => l.startsWith("芒果TV_")).map(l => ({
  type: /type=http-(response|request)/.exec(l)[1],
  re: /pattern=(\S+?),requires-body/.exec(l)[1],
  keys: [...l.matchAll(/(\w+)=\{\{\{/g)].map(m => m[1])
}));
const lpRules = lp.split("\n").filter(l => /^http-(response|request) /.test(l)).map(l => ({
  type: /^http-(\w+)/.exec(l)[1],
  re: /^http-\w+ (\S+) script-path/.exec(l)[1],
  keys: [...l.matchAll(/(\w+)=\{\w+\}/g)].map(m => m[1]).filter(k => k !== "LogLevel")
}));
const qxRules = qx.split("\n").filter(l => l.startsWith("^") && l.includes(" url ")).map(l => {
  const m = /^(\S+) url (script-response-body|script-echo-response|script-request-header) \S+?mgtvad\.js(?:#(.*))?$/.exec(l);
  const isReq = m[2] === "script-echo-response" || m[2] === "script-request-header";
  return { type: isReq ? "request" : "response", re: m[1], keys: argKeys(m[3]) };
});
const stRules = st.split("\n    - match: ").slice(1).map(b => ({
  re: /^'([^']+)'/.exec(b)[1],
  type: /type: (\w+)/.exec(b)[1],
  keys: argKeys((/argument: '([^']*)'/.exec(b) || [])[1])
}));

const sgDomains = [...sg.matchAll(/^DOMAIN,([^,]+),REJECT-NO-DROP/gm)].map(m => m[1]);
const lpDomains = [...lp.matchAll(/^DOMAIN, ([^,]+), REJECT/gm)].map(m => m[1]);
const qxDomains = [...qx.matchAll(/^host, ([^,]+), reject/gm)].map(m => m[1]);
const stDomains = [...st.matchAll(/- DOMAIN,([^,]+),REJECT/g)].map(m => m[1]);
const sgMitm = /^hostname = %APPEND% (.+)$/m.exec(sg)[1].split(", ");
const lpMitm = /^hostname = (.+)$/m.exec(lp)[1].split(", ");
const qxMitm = /^hostname = (.+)$/m.exec(qx)[1].split(", ");
const stMitm = [...st.matchAll(/^    - ([\w.-]+)$/gm)].map(m => m[1]);

const platforms = { Surge: sgRules, Loon: lpRules, QX: qxRules, Stash: stRules };
const routeKeys = [...new Set(ROUTES.map(r => r.key))].sort();
const allKeys = Object.keys(database).sort();
// 字符串键（TICKET）走请求阶段 BoxJS，不放在四端 argument/switch 里
const flagKeys = allKeys.filter(k => typeof database[k] !== "string");

const samples = [
  "https://mobile.da.mgtv.com/json/app/bdboot", "https://mobile.da.mgtv.com/creative/list",
  "https://mobile.da.mgtv.com/m/page", "https://mobile.da.mgtv.com/m/bdpage", "https://mobile.da.mgtv.com/app/el", "https://mobile.da.mgtv.com/channel/rprain",
  "https://mobile.da.mgtv.com/app/player", "https://mobile.da.mgtv.com/app/barrage", "https://mobile.da.mgtv.com/app/progress",
  "https://mobile.api.mgtv.com/mobile/getConfig", "https://mobile.api.mgtv.com/mobile/config?code=1",
  "https://dc.bz.mgtv.com/dynamic/v1/channel/ads?type=5", "https://pianku.api.mgtv.com/rider/list/mobile/v4?a=1",
  "https://layer.bz.mgtv.com/layer/conf?a=1", "https://layer.bz.mgtv.com/layer/confv2?a=1",
  "https://floor.bz.mgtv.com/floor/detail?a=1", "https://damang.api.mgtv.com/drop/down/second/floor?a=1",
  "https://vip.bz.mgtv.com/client/dynamic_entry?a=1", "https://me.bz.mgtv.com/v4/module/list?pos=on",
  "https://hb-airender.api.mgtv.com/api/v1/ai-app/vod/apps?a=1", "https://hb-airender.api.mgtv.com/api/v1/ai-app/vod/participants?a=1",
  "https://mobile-thor.api.mgtv.com/v1/vod/info?a=1", "http://recom.api.mgtv.com/xyt/banner?jumpUrl=",
  "https://hb-boom.api.mgtv.com/release/pullReleaseInfo"
];
const cap = path.join(root, "../api-captures/2026-11-29-182802/requests.jsonl");
const real = fs.existsSync(cap) ? fs.readFileSync(cap, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l).url) : [];
const routed = [...new Set([...samples, ...real])].filter(u => ROUTES.some(r => r.re.test(u)));
const noise = [
  "https://dc.bz.mgtv.com/dynamic/v1/channel/index/x/9.4.8/27.3/10101001/space/0/5/60", "https://mobile-stream.api.mgtv.com/v1/video/source?a=1",
  "https://mobile.da.mgtv.com/sdk/config", "https://mobile.da.mgtv.com/init/check", "https://layer.bz.mgtv.com/layer/report?act=pv", "https://layer.bz.mgtv.com/layer/v2/report?a=1",
  "https://vip.bz.mgtv.com/client/dynamic_event?a=1", "https://mobile.api.mgtv.com/config/play?a=1", "https://pianku.api.mgtv.com/rider/config/channel/v1?a=1",
  "https://hb-airender.api.mgtv.com/api/v1/ai-app/vod/other", "https://me.bz.mgtv.com/v4/other", SETTINGS_URL,
  "https://mobile-thor.api.mgtv.com/v1/vod/highlight/list?a=1", "https://mobile-thor.api.mgtv.com/v1/vod/video/point/list?a=1", "https://recom.api.mgtv.com/other", "https://mobile.api.mgtv.com/v2/mobile/checkUpdate?a=1", "https://hb-boom.api.mgtv.com/other"
];

t("每个开关键都有对应的默认设置（字符串键走请求阶段不在路由里）", () => assert.deepEqual(routeKeys, flagKeys));

for (const [name, list] of Object.entries(platforms)) {
  const res = list.filter(x => x.type === "response");
  const req = list.filter(x => x.type === "request");
  t(`${name}: 正则都能编译`, () => { for (const x of list) new RegExp(x.re); });
  t(`${name}: 响应规则的开关键合起来正好是 ${routeKeys.length} 个，且不重复`, () => {
    const keys = res.flatMap(x => x.keys);
    assert.equal(new Set(keys).size, keys.length, "有开关键出现在多条规则里");
    assert.deepEqual([...keys].sort(), routeKeys);
  });
  t(`${name}: 请求规则：设置页 + 播放源各有一条`, () => {
    const settingsRule = req.find(r => new RegExp(r.re).test(SETTINGS_URL));
    assert.ok(settingsRule, "缺设置页请求规则");
    assert.deepEqual([...settingsRule.keys].sort(), name === "QX" ? [] : flagKeys);
    const videoRule = req.find(r => new RegExp(r.re).test("https://mobile-stream.api.mgtv.com/v1/video/source?a=1"));
    assert.ok(videoRule, "缺 video/source 请求规则");
    assert.equal(videoRule.keys.length, 0, "ticket 从 BoxJS 读，不应有 argument 键");
    assert.equal(req.length, 2, "预期恰好 2 条请求规则");
  });
  t(`${name}: 脚本路由命中的 ${routed.length} 个 URL 各被一条响应规则覆盖，且开关键齐全`, () => {
    for (const u of routed) {
      const need = new Set(ROUTES.filter(r => r.re.test(u)).map(r => r.key));
      const hit = res.filter(x => new RegExp(x.re).test(u));
      assert.equal(hit.length, 1, `命中 ${hit.length} 条规则: ${u}`);
      for (const k of need) assert.ok(hit[0].keys.includes(k), `缺开关键 ${k}: ${u}`);
    }
  });
  t(`${name}: 不误命中无关接口，设置页不被响应规则命中`, () => {
    for (const u of noise) assert.ok(!res.some(x => new RegExp(x.re).test(u)), `误命中 ${u}`);
    const settingsRule = req.find(r => new RegExp(r.re).test(SETTINGS_URL));
    for (const u of routed) assert.ok(!new RegExp(settingsRule.re).test(u), `设置页规则误命中 ${u}`);
  });
}

t("四端 REJECT 域名一致且非空", () => {
  assert.ok(sgDomains.length >= 10);
  const s = JSON.stringify([...sgDomains].sort());
  assert.equal(JSON.stringify([...lpDomains].sort()), s, "Loon");
  assert.equal(JSON.stringify([...qxDomains].sort()), s, "QX");
  assert.equal(JSON.stringify([...stDomains].sort()), s, "Stash");
});
t("没有屏蔽 mobile.da.mgtv.com 整域", () => {
  for (const d of sgDomains) assert.notEqual(d, "mobile.da.mgtv.com");
});
t("四端 MitM 主机一致，覆盖脚本涉及的所有主机和设置页", () => {
  const s = JSON.stringify([...sgMitm].sort());
  assert.equal(JSON.stringify([...lpMitm].sort()), s, "Loon");
  assert.equal(JSON.stringify([...qxMitm].sort()), s, "QX");
  assert.equal(JSON.stringify([...stMitm].sort()), s, "Stash");
  for (const u of [...routed, SETTINGS_URL]) assert.ok(sgMitm.includes(new URL(u).host), `MitM 缺 ${new URL(u).host}`);
});
t("Surge 参数声明与占位符一一对应（字符串键不放 argument）", () => {
  const decl = /^#!arguments= (.+)$/m.exec(sg)[1].split(",").map(x => x.split(":")[0]);
  const used = [...sg.matchAll(/\{\{\{([^}]+)\}\}\}/g)].map(m => m[1]);
  assert.deepEqual([...new Set(used)].sort(), [...decl].sort());
  assert.equal(decl.length, flagKeys.length);
});
t("Loon [Argument] 与脚本参数一致（字符串键不放 switch）", () => {
  assert.deepEqual([...lp.matchAll(/^(\w+) = switch,/gm)].map(m => m[1]).sort(), flagKeys);
  assert.ok(/^LogLevel = select,/m.test(lp));
});
t("BoxJS 键 / 默认值与脚本默认设置一致", () => {
  const j = JSON.parse(read("mgtv.boxjs.json"));
  const settings = j.apps.flatMap(a => a.settings);
  for (const k of [...Object.keys(database), "LogLevel"]) {
    const s = settings.find(x => x.id === `mgtv_${k}`);
    assert.ok(s, `缺 mgtv_${k}`);
    assert.equal(String(s.val), String(k === "LogLevel" ? "info" : database[k]), `默认值不一致 ${k}`);
    assert.ok(j.apps.some(a => a.keys.includes(`mgtv_${k}`)), `app.keys 缺 mgtv_${k}`);
  }
});
t("所有配置指向同一个脚本地址", () => {
  const urls = new Set([sg, lp, qx, st].flatMap(x => [...x.matchAll(/https:\/\/raw\.githubusercontent\.com\/[^\s,#]+mgtvad\.js/g)].map(m => m[0])));
  assert.equal(urls.size, 1, [...urls].join(" | "));
});

console.log(`\n${pass} 通过，${fail} 失败（脚本路由命中 ${routed.length} 个 URL，其中真实抓包 ${real.length ? "已加载" : "未加载"}）`);
process.exit(fail ? 1 : 0);
