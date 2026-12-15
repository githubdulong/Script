// 验证打包产物：node test/dist.js [抓包目录]（先 npm run build）
import "./setup.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import database from "../src/database.mjs";
import { ROUTES } from "../src/process/handlers/index.mjs";
import { rewrite } from "../src/process/Response.mjs";
import { run } from "./harness.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const queue = [];
const t = (name, fn) => queue.push([name, fn]);

const code = fs.readFileSync(path.join(root, "dist/mgtvad.js"), "utf8");
const VAST = '<VAST version="3.0"><Ad type="banner" id="1"><InLine/></Ad><Extensions><Ads></Ads></Extensions></VAST>';
const VAST_EMPTY = '<VAST version="3.0"><Extensions><Ads></Ads></Extensions></VAST>';
const PAGE = "https://mobile.da.mgtv.com/m/page";
const SETTINGS = "https://mobile.api.mgtv.com/mgtv-ad-settings";
const res = (url, body, opt = {}) => run(code, { request: { url, headers: {} }, response: { status: 200, headers: {}, body }, ...opt });
const req = (p, headers = {}, opt = {}) => run(code, { request: { url: `https://mobile.api.mgtv.com${p}`, headers }, ...opt });

t("根目录的 mgtvad.js 与 dist 产物一致（没忘记复制）", () => {
  assert.equal(fs.readFileSync(path.join(root, "mgtvad.js"), "utf8"), code);
});
t("产物带构建时间和项目名注释，不含 import / export", () => {
  assert.ok(/^\/\/ 最新构建时间: \d{4}-\d\d-\d\d \d\d:\d\d:\d\d \(UTC\+8\)\n\/\* 芒果TV去广告 - Rollup build \*\//.test(code));
  assert.ok(!/(^|[;}\n])\s*(import|export)\s*[{*\w]/.test(code.slice(100)));
});

for (const env of ["Surge", "Stash", "Loon", "Quantumult X"]) {
  t(`${env}：响应阶段删广告，只返回 body`, async () => {
    const { out } = await res(PAGE, VAST, { env, argument: env === "Quantumult X" ? undefined : "PAGE=1" });
    assert.deepEqual(out, { body: VAST_EMPTY });
  });
}
t("无广告 / 非目标响应：返回 {}", async () => {
  assert.deepEqual((await res(PAGE, VAST_EMPTY)).out, {});
  assert.deepEqual((await res("https://example.com/", VAST)).out, {});
  assert.deepEqual((await res(PAGE, "")).out, {});
  assert.deepEqual((await res("https://vip.bz.mgtv.com/client/dynamic_entry", "not json")).out, {});
});
t("参数关闭开关：Surge 字符串 / Loon 对象与占位符", async () => {
  assert.deepEqual((await res(PAGE, VAST, { argument: "PAGE=0" })).out, {});
  assert.deepEqual((await res(PAGE, VAST, { env: "Loon", argument: { PAGE: false } })).out, {});
  assert.deepEqual((await res(PAGE, VAST, { env: "Loon", argument: { PAGE: "{PAGE}" } })).out, { body: VAST_EMPTY });
  assert.deepEqual((await res(PAGE, VAST, { env: "Loon", argument: "PAGE=false&LogLevel=off" })).out, {});
});
t("BoxJS / 设置页的值优先于模块参数（各平台存储接口）", async () => {
  for (const env of ["Surge", "Loon", "Stash", "Quantumult X"]) {
    const store = new Map([["mgtv_PAGE", "0"]]);
    assert.deepEqual((await res(PAGE, VAST, { env, argument: "PAGE=1", store })).out, {}, env);
  }
});
t("同一个 URL 多个开关一次处理：config 同时改广告开关、助手、周边标签", async () => {
  const body = JSON.stringify({ data: { dc_adConfig: "1", XmsellSwitch: "1", mg_agent_switch: '{"enable":1}', keep: 1 } });
  const { out } = await res("https://mobile.api.mgtv.com/mobile/config?code=1", body);
  const d = JSON.parse(out.body).data;
  assert.equal(d.dc_adConfig, "0"); assert.equal(d.XmsellSwitch, "0"); assert.equal(JSON.parse(d.mg_agent_switch).enable, 0); assert.equal(d.keep, 1);
});
t("底部「周边」标签：默认隐藏，参数或设置页关掉开关就保留", async () => {
  const cfg = JSON.stringify({ data: { XmsellSwitch: "1", damang_duanju_tab: "1" } });
  const u = "https://mobile.api.mgtv.com/mobile/config";
  assert.deepEqual(JSON.parse((await res(u, cfg)).out.body).data, { XmsellSwitch: "0", damang_duanju_tab: "1" });
  assert.deepEqual((await res(u, cfg, { argument: "SHOPTAB=0" })).out, {});
  assert.deepEqual((await res(u, cfg, { store: new Map([["mgtv_SHOPTAB", "0"]]) })).out, {});
});
t("首页「芒果卡」挂件：产物里清空，设置页关掉后保留", async () => {
  const body = JSON.stringify({ code: 0, data: { featureHomePageReleases: [{ id: 129 }] } });
  const u = "https://hb-boom.api.mgtv.com/release/pullReleaseInfo";
  assert.deepEqual(JSON.parse((await res(u, body)).out.body).data.featureHomePageReleases, []);
  assert.deepEqual((await res(u, body, { store: new Map([["mgtv_PENDANT", "0"]]) })).out, {});
});
t("我的页：删 banner 并加入设置入口", async () => {
  const body = JSON.stringify({ data: { list: [{ id: 7, moduleType: 6, data: [] }, { id: 6, moduleType: 1500, data: [{ id: 15, pid: 6 }] }] } });
  const { out } = await res("https://me.bz.mgtv.com/v4/module/list?pos=on", body);
  const list = JSON.parse(out.body).data.list;
  assert.deepEqual(list.map(m => m.id), [6]);
  assert.equal(list[0].data[1].title, "去广告设置");
});
t("日志级别 debug 时放行也会记日志", async () => {
  const { logs } = await res("https://dc.bz.mgtv.com/dynamic/v1/channel/ads", '{"data":{}}', { store: new Map([["mgtv_LogLevel", "debug"]]) });
  assert.ok(logs.some(l => l.includes("[MGTV] 放行")), logs.join("\n"));
});

t("请求阶段：返回设置页（Surge 包在 response 里）", async () => {
  const { out } = await req("/mgtv-ad-settings");
  assert.equal(out.response.status, 200);
  assert.ok(out.response.headers["Content-Type"].startsWith("text/html"));
  assert.ok(out.response.body.includes('data-k="BOOT" checked>'));
});
t("请求阶段：QX 直接返回 {status, headers, body}，状态码转成状态行", async () => {
  const { out } = await req("/mgtv-ad-settings", {}, { env: "Quantumult X" });
  assert.equal(out.status, "HTTP/1.1 200 OK");
  assert.ok(out.body.includes("<title>去广告设置</title>"));
});
t("设置页读取参数：模块里关掉的开关在页面上显示为关", async () => {
  const { out } = await req("/mgtv-ad-settings", {}, { argument: "BOOT=0&PAGE=1" });
  assert.ok(out.response.body.includes('data-k="BOOT">'));
  assert.ok(out.response.body.includes('data-k="PAGE" checked>'));
});
t("设置页保存后，响应阶段立即生效；恢复默认后回到参数值", async () => {
  const store = new Map();
  assert.equal((await req("/mgtv-ad-settings/set?k=PAGE&v=0", {}, { store })).out.response.status, 403);
  const saved = await req("/mgtv-ad-settings/set?k=PAGE&v=0", { "x-mgtv": "1" }, { store });
  assert.equal(saved.out.response.status, 200);
  assert.equal(store.get("mgtv_PAGE"), "0");
  assert.deepEqual((await res(PAGE, VAST, { store })).out, {});
  assert.equal((await req("/mgtv-ad-settings/reset", { "x-mgtv": "1" }, { store })).out.response.status, 200);
  assert.equal(store.size, 0);
  assert.deepEqual((await res(PAGE, VAST, { store })).out, { body: VAST_EMPTY });
});
t("设置页：QX 的存储走 $prefs", async () => {
  const store = new Map();
  const r = await req("/mgtv-ad-settings/set?k=BOOT&v=0", { "x-mgtv": "1" }, { env: "Quantumult X", store });
  assert.equal(r.out.status, "HTTP/1.1 200 OK");
  assert.equal(store.get("mgtv_BOOT"), "0");
  await req("/mgtv-ad-settings/reset", { "x-mgtv": "1" }, { env: "Quantumult X", store });
  assert.equal(store.size, 0);
});

const cap = path.resolve(process.argv[2] || path.join(root, "../api-captures/2026-11-29-182802"));
if (!fs.existsSync(path.join(cap, "requests.jsonl"))) {
  console.log(`（跳过抓包对照：找不到 ${cap}）`);
} else {
  const rows = fs.readFileSync(path.join(cap, "requests.jsonl"), "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
  const read = b => {
    let buf = fs.readFileSync(path.join(cap, b.file));
    try { if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch { /* 截断的 gzip 当原文 */ }
    return buf.toString("utf8");
  };
  const defaults = { ...database };
  const hits = rows.filter(r => r.responseBody?.file && ROUTES.some(x => x.re.test(r.url)));
  t(`抓包里命中规则的 ${hits.length} 条真实响应：产物与源码结果一致`, async () => {
    let changed = 0;
    for (const r of hits) {
      const body = read(r.responseBody);
      const expected = rewrite(r.url, body, defaults);
      const { out } = await res(r.url, body);
      assert.deepEqual(out, expected === null ? {} : { body: expected }, `${r.id} ${r.url.slice(0, 80)}`);
      if (expected !== null) changed++;
    }
    console.log(`  产物对照：${hits.length} 条，其中 ${changed} 条被改写`);
  });
}

let pass = 0, fail = 0;
for (const [name, fn] of queue) {
  try { await fn(); pass++; } catch (e) { fail++; console.log(`✗ ${name}\n    ${String(e.message).split("\n")[0]}`); }
}
console.log(`\n${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
