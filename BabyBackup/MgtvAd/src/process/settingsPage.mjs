// App 内设置页：「我的」页入口打开 /mgtv-ad-settings，开关保存到 mgtv_<KEY>（与 BoxJS 共用，优先级最高）
import { $app, Storage } from "@nsnanocat/util";
import database from "../database.mjs";
import { SETTINGS_PATH } from "../function/entry.mjs";
import setENV from "../function/setENV.mjs";
import { GROUPS, renderPage } from "./settingsView.mjs";

const FIELDS = new Set(GROUPS.flatMap(g => g.items.map(([k]) => k)));
// database 里默认值是字符串的键允许任意值（不限 0/1）
const STRING_KEYS = new Set(Object.keys(database).filter(k => typeof database[k] === "string"));

function parseUrl(url) {
  const m = /^https?:\/\/[^/]+(\/[^?#]*)(?:\?([^#]*))?/.exec(String(url));
  const query = {};
  for (const kv of (m?.[2] ?? "").split("&")) {
    if (!kv) continue;
    const i = kv.indexOf("=");
    const dec = s => decodeURIComponent(s.replace(/\+/g, " "));
    query[dec(i < 0 ? kv : kv.slice(0, i))] = i < 0 ? "" : dec(kv.slice(i + 1));
  }
  return { path: m?.[1] ?? "", query };
}

const reply = (status, type, body) => ({
  status,
  headers: { "Content-Type": `${type};charset=utf-8`, "Cache-Control": "no-store" },
  body
});
const json = (status, obj) => reply(status, "application/json", JSON.stringify(obj));

// 删除存储项；Loon 写空串不可靠，先试 write(null)，不行退回写空串（setENV 忽略空值）
function clearItem(key) {
  if ($app === "Quantumult X") return $prefs.removeValueForKey(key);
  if (typeof $persistentStore === "undefined") return Storage.removeItem(key);
  try { if ($persistentStore.write(null, key)) return; } catch { /* 退回写空串 */ }
  $persistentStore.write("", key);
}

// 请求阶段入口：GET 返回页面；写入需带 x-mgtv 头，防跨站触发
export async function SettingsPage($request) {
  let route;
  try { route = parseUrl($request.url); } catch { return json(400, { ok: false }); }
  const sub = route.path.slice(SETTINGS_PATH.length);
  if (sub === "" || sub === "/") return reply(200, "text/html", renderPage(setENV(database)));

  const hasHeader = Object.keys($request.headers ?? {}).some(k => k.toLowerCase() === "x-mgtv");
  if (!hasHeader) return json(403, { ok: false });

  if (sub === "/set") {
    const { k, v } = route.query;
    if (!FIELDS.has(k)) return json(400, { ok: false });
    if (!STRING_KEYS.has(k) && v !== "0" && v !== "1") return json(400, { ok: false });
    Storage.setItem(`mgtv_${k}`, v ?? "");
    return json(200, { ok: true });
  }
  if (sub === "/reset") {
    for (const k of FIELDS) clearItem(`mgtv_${k}`);
    return json(200, { ok: true });
  }
  return json(404, { ok: false });
}
