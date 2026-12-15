// 设置合并：默认值 → $argument → BoxJS / 设置页（键 mgtv_*，最高）
import { $argument, Console, Storage } from "@nsnanocat/util";
import database from "../database.mjs";

// 转 0/1，无效值取默认
export function toFlag(v, def) {
  if (v === undefined || v === null || v === "" || v === "null") return def;
  if (typeof v === "boolean") return v ? 1 : 0;
  const s = String(v).trim().toLowerCase();
  if (s === "1" || s === "true" || s === "on") return 1;
  if (s === "0" || s === "false" || s === "off") return 0;
  return def;
}

export default function setENV(db = database, arg = $argument) {
  const level = Storage.getItem("mgtv_LogLevel", null) || arg?.LogLevel;
  if (level) Console.logLevel = level;
  const settings = {};
  for (const k of Object.keys(db)) {
    if (typeof db[k] === "string") {
      // 字符串键只走 Storage，不放在 argument
      const v = Storage.getItem(`mgtv_${k}`, null);
      settings[k] = (v == null || v === "") ? "" : String(v).trim();
    } else {
      settings[k] = toFlag(Storage.getItem(`mgtv_${k}`, null), toFlag(arg?.[k], db[k]));
    }
  }
  Console.debug(`[MGTV/setENV] ${JSON.stringify(settings)}`);
  return settings;
}
