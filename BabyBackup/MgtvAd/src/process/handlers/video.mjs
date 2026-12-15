// video/source 请求阶段：替换 Query 里已有的 ticket 参数，保留原始大小写
export function ticketReplace(url, ticket) {
  if (!ticket) return null;
  const t = ticket.trim();
  if (!/^[0-9a-f]{32}$/i.test(t)) return null;
  const replaced = url.replace(/([?&]ticket=)[^&]*/i, `$1${t}`);
  return replaced !== url ? replaced : null;
}
