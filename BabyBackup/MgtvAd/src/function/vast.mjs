// 删所有 <Ad>（含嵌套、自闭合）；不碰 <Ads> / <AdSystem>，CDATA 里的文本不参与匹配
export function stripVastAds(xml) {
  const re = /<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)Ad(?=[\s>/])[^>]*?(\/?)>/g;
  let out = "", last = 0, depth = 0, cut = 0, count = 0, m;
  while ((m = re.exec(xml))) {
    if (m[0][1] === "!") continue;
    const close = m[1] === "/";
    const self = m[2] === "/";
    if (!close) {
      if (depth === 0) cut = m.index;
      if (self) {
        if (depth === 0) { out += xml.slice(last, cut); last = re.lastIndex; count++; }
      } else depth++;
    } else if (depth > 0 && --depth === 0) {
      out += xml.slice(last, cut); last = re.lastIndex; count++;
    }
  }
  return { body: out + xml.slice(last), count };
}
