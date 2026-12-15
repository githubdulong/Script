// 解析 JSON，兼容 JSONP 外壳；失败返回 null
export function parseJson(body) {
  let head = "", tail = "", text = body;
  const w = /^(\s*[\w$.]+\()([\s\S]*)(\)\s*;?\s*)$/.exec(body);
  if (w) { head = w[1]; text = w[2]; tail = w[3]; }
  try {
    return { data: JSON.parse(text), stringify: o => head + JSON.stringify(o) + tail };
  } catch {
    return null;
  }
}

// 开关改成 on / off，保持原来的字符串或数字类型；键不存在或已是目标值返回 false
export function setFlag(obj, key, on) {
  if (!(key in obj)) return false;
  const next = typeof obj[key] === "string" ? (on ? "1" : "0") : (on ? 1 : 0);
  if (obj[key] === next) return false;
  obj[key] = next;
  return true;
}

// 改字段，返回是否有变化
export function patch(obj, values) {
  let hit = false;
  for (const [k, v] of Object.entries(values)) {
    if (k in obj && obj[k] !== v) { obj[k] = v; hit = true; }
  }
  return hit;
}
