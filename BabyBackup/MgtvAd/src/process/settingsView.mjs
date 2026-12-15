// 设置页：分组与页面渲染
import { SETTINGS_PATH } from "../function/entry.mjs";

// [键, 名称]
export const GROUPS = [
  {
    title: "广告",
    hint: "开启即去除，重启 App 后生效。",
    items: [["BOOT", "开屏广告"], ["PAGE", "页面广告"], ["PLAYER", "播放器广告"], ["CHANNEL", "频道与片库广告位"], ["CONFIG", "服务端广告开关"]]
  },
  {
    title: "弹窗与推广",
    hint: "开启即去除，重启或下拉刷新后生效。",
    items: [["LAYER", "运营弹窗"], ["FLOOR", "下拉二楼"], ["VIPENTRY", "会员推广入口"], ["MEBANNER", "我的页横幅与游戏记录"], ["PENDANT", "首页「芒果卡」挂件"], ["SHOPMOD", "播放页「周边大放送」"]]
  },
  {
    title: "底部标签",
    hint: "开启即隐藏，重启 App 后生效。",
    items: [["SHOPTAB", "「周边」"]]
  },
  {
    title: "AI",
    hint: "开启即去除，重启 App 后生效。",
    items: [["AIPLAY", "AI 玩空间与热门作品"], ["AGENT", "AI 悬浮助手"]]
  },
  {
    title: "会员",
    hint: "请粘贴会员 ticket，留空则不修改。",
    items: [["TICKET", "ticket", "text", "32 位十六进制"]]
  }
];

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const CSS = `
:root{color-scheme:light dark;--bg:#f4f5f7;--card:#fff;--text:#14151a;--sub:#8a8b90;--hd:#74757a;--line:#f0f0f0;--on:#ff6a2b;--off:#c8c8cc;--inp:#f4f5f7}
@media(prefers-color-scheme:dark){:root{--bg:#0e0f11;--card:#1c1d20;--text:#f2f2f4;--sub:#8b8b90;--hd:#8b8b90;--line:#2a2b2e;--off:#48484d;--inp:#0e0f11}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;padding:0 16px 40px;background:var(--bg);color:var(--text);font:15px/1.4 -apple-system,"PingFang SC",sans-serif}
.card{margin-top:16px;background:var(--card);border-radius:10px;overflow:hidden}
.hd{display:flex;align-items:center;height:38px;padding:0 16px;font-size:12px;color:var(--hd);border-bottom:1px solid var(--line)}
ul{margin:0;padding:0;list-style:none}
li{display:flex;align-items:center;justify-content:space-between;min-height:48px;padding:0 12px 0 16px}
li+li{border-top:1px solid var(--line)}
p{margin:8px 16px 0;font-size:11px;color:var(--sub)}
input[type=checkbox]{appearance:none;-webkit-appearance:none;position:relative;flex:none;width:50px;height:28px;margin:0;border-radius:14px;background:var(--off);transition:background .2s}
input[type=checkbox]::after{content:"";position:absolute;top:2px;left:2px;width:24px;height:24px;border-radius:12px;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2);transition:transform .2s}
input[type=checkbox]:checked{background:var(--on)}
input[type=checkbox]:checked::after{transform:translateX(22px)}
input[type=text]{width:200px;padding:7.5px 10px;border:1px solid var(--line);border-radius:7.5px;background:var(--inp);color:var(--text);font:16px/1.4 inherit;outline:none;transform:scale(.8);transform-origin:right center}
input[type=text]:focus{border-color:var(--on)}
#reset{display:block;width:100%;height:48px;margin-top:16px;padding:0;border:0;border-radius:10px;background:var(--card);color:var(--on);font:inherit}
#t{position:fixed;left:50%;bottom:36px;transform:translateX(-50%);padding:8px 16px;border-radius:16px;background:rgba(60,60,60,.92);color:#fff;font-size:14px;opacity:0;transition:opacity .2s;pointer-events:none}
#t.show{opacity:1}`;

const JS = `
var t=document.getElementById("t");
function tip(m){t.textContent=m;t.className="show";clearTimeout(tip.h);tip.h=setTimeout(function(){t.className=""},1200)}
function call(q,cb){fetch("${SETTINGS_PATH}/"+q,{headers:{"x-mgtv":"1"}}).then(function(r){return r.json()}).then(function(j){cb(!!j.ok)}).catch(function(){cb(false)})}
document.querySelectorAll("input[type=checkbox]").forEach(function(e){e.addEventListener("change",function(){
call("set?k="+encodeURIComponent(e.dataset.k)+"&v="+(e.checked?1:0),function(ok){tip(ok?"已保存":"保存失败");if(!ok)e.checked=!e.checked})})});
document.querySelectorAll("input[type=text]").forEach(function(e){e.addEventListener("blur",function(){
call("set?k="+encodeURIComponent(e.dataset.k)+"&v="+encodeURIComponent(e.value.trim()),function(ok){tip(ok?"已保存":"保存失败")})})});
var r=document.getElementById("reset"),armed=false;
r.addEventListener("click",function(){if(!armed){armed=true;r.textContent="再点一次确认恢复默认";setTimeout(function(){armed=false;r.textContent="恢复默认"},3000);return}call("reset",function(ok){if(ok)location.reload();else tip("操作失败")})});`;

export function renderPage(values) {
  const sections = GROUPS.map(g => {
    const rows = g.items.map(([k, label, type, placeholder]) => {
      if (type === "text") {
        const val = esc(values[k] ?? "");
        const ph = esc(placeholder ?? "");
        return `<li><span>${esc(label)}</span><input type="text" data-k="${k}" value="${val}" placeholder="${ph}"></li>`;
      }
      return `<li><span>${esc(label)}</span><input type="checkbox" data-k="${k}"${values[k] === 1 ? " checked" : ""}></li>`;
    }).join("");
    return `<section class="card"><div class="hd">${esc(g.title)}</div><ul>${rows}</ul></section><p>${esc(g.hint)}</p>`;
  }).join("");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>去广告设置</title><style>${CSS}</style></head><body>${sections}<button id="reset">恢复默认</button><div id="t"></div><script>${JS}</script></body></html>`;
}
