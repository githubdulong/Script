// 响应路由分发：按 URL 找到命中的路由，json 解析一次依次处理，text 直接处理
import { Console } from "@nsnanocat/util";
import database from "../database.mjs";
import { parseJson } from "../function/json.mjs";
import setENV from "../function/setENV.mjs";
import { ROUTES } from "./handlers/index.mjs";

// 返回新 body；无需改写返回 null
export function rewrite(url, body, settings) {
  if (!url || typeof body !== "string" || !body) return null;
  const on = [];
  for (const r of ROUTES) {
    if (!r.re.test(url)) continue;
    if (settings[r.key]) on.push(r);
    else Console.debug(`[MGTV] ${r.key} 已关闭`);
  }
  let text = body, changed = false;

  const jsonRoutes = on.filter(r => r.type === "json");
  const parsed = jsonRoutes.length ? parseJson(text) : null;
  if (parsed) {
    let hit = false;
    for (const r of jsonRoutes) {
      try { if (r.fn(parsed.data)) hit = true; } catch (e) { Console.error(`[MGTV] ${r.key} 异常: ${e?.message || e}`); }
    }
    if (hit) { text = parsed.stringify(parsed.data); changed = true; }
  }

  for (const r of on.filter(r => r.type === "text")) {
    try {
      const out = r.fn(text);
      if (out !== null) { text = out; changed = true; }
    } catch (e) { Console.error(`[MGTV] ${r.key} 异常: ${e?.message || e}`); }
  }
  return changed ? text : null;
}

const textOf = body => (typeof body === "string" ? body : new TextDecoder().decode(body));

// 返回给 done 的内容：改了只带 body，没改返回 {}
export async function Response($request, $response) {
  const url = $request?.url;
  const body = $response?.body;
  if (!url || !body) return {};
  const out = rewrite(url, textOf(body), setENV(database));
  if (out === null) {
    Console.debug(`[MGTV] 放行 ${url}`);
    return {};
  }
  Console.info(`[MGTV] 已处理 ${url.replace(/\?.*$/, "")}`);
  return { body: out };
}
