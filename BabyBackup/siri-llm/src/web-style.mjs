/**
 * 设置面板的样式：玻璃质感（接近 iOS 的液态玻璃）。
 * 背后是一层固定不动的彩色渐变，卡片、标签栏、保存栏、弹层都是磨砂玻璃（背景模糊 + 半透明 + 一圈亮边），滚动时能透出底下的颜色。
 * 手机上底部是悬浮的玻璃标签栏，宽屏（电脑、iPad 横屏）左边是悬浮的玻璃侧栏；跟随系统的浅色 / 深色模式；
 * 适配刘海和底部横条（安全区域）。输入框字号不小于 16px，否则 iOS 一点输入框就会放大页面。
 *
 * 可读性优先：正文和背景的对比度不低于 4.5:1，玻璃的透明度留够；
 * 系统要求「降低透明度」「提高对比度」或浏览器不支持背景模糊时，退回接近不透明的卡片；「减少动态效果」时不播动画。
 *
 * 页面的内容安全策略不允许 style 属性和外部资源，所以样式全在这里，颜色全用变量。
 */
export const STYLE = `
:root{color-scheme:light dark;--bg:#e9edfb;--g-o1a:#fbcfe8;--g-o1b:#c084fc;--g-o2a:#a5f3fc;--g-o2b:#60a5fa;--g-o3a:#fde68a;--g-o3b:#fb923c;--g-k1:rgba(139,92,246,.5);--g-k2:rgba(34,211,238,.42);--g-k3:rgba(59,130,246,.42);--g-k4:rgba(244,114,182,.42);--mesh:radial-gradient(circle clamp(90px,30vmin,200px) at 88% 15%,var(--g-o1a) 0,var(--g-o1b) 58%,transparent 75%),radial-gradient(circle clamp(110px,38vmin,240px) at 4% 72%,var(--g-o2a) 0,var(--g-o2b) 60%,transparent 76%),radial-gradient(circle clamp(56px,19vmin,120px) at 99% 57%,var(--g-o3a) 0,var(--g-o3b) 58%,transparent 74%),radial-gradient(circle 52vmax at 6% 0%,var(--g-k1),transparent 70%),radial-gradient(circle 46vmax at 100% 6%,var(--g-k2),transparent 70%),radial-gradient(circle 52vmax at 96% 100%,var(--g-k3),transparent 70%),radial-gradient(circle 48vmax at 0% 96%,var(--g-k4),transparent 70%);--text:#0e1322;--muted:#454e66;--faint:#646d84;--accent:#4a55e8;--accent-top:#5a66f4;--accent-bot:#4048d8;--on-accent:#fff;--link:#3a42c8;--soft:rgba(74,85,232,.12);--ring:rgba(74,85,232,.32);--good:#055233;--good-bg:rgba(18,183,106,.16);--bad:#971c12;--bad-bg:rgba(240,68,56,.14);--warn:#783f0a;--warn-bg:rgba(247,144,9,.2);--good-fill:#12b76a;--warn-fill:#f79009;--bad-fill:#f04438;--a-card:.5;--a-nav:.72;--a-strong:.78;--glass:rgba(255,255,255,var(--a-card));--glass-nav:rgba(255,255,255,var(--a-nav));--glass-strong:rgba(255,255,255,var(--a-strong));--thin:rgba(255,255,255,.42);--field:rgba(255,255,255,.62);--pick:rgba(255,255,255,.82);--hi:rgba(255,255,255,.75);--sheen:rgba(255,255,255,.4);--rim-a:rgba(255,255,255,.95);--rim-b:rgba(255,255,255,.32);--rim-c:rgba(90,100,170,.16);--rim-d:rgba(255,255,255,.7);--line:rgba(30,40,90,.1);--line-strong:rgba(30,40,90,.2);--inset:inset 0 1px 2px rgba(30,40,90,.08);--switch-off:rgba(100,110,150,.3);--shadow:0 10px 30px -10px rgba(40,50,120,.28),0 2px 8px rgba(40,50,120,.07);--float:0 18px 44px -12px rgba(30,40,110,.38),0 4px 12px rgba(30,40,110,.1);--overlay:rgba(14,19,40,.36);--toast:rgba(20,26,46,.88);--tab-h:74px;--side-w:244px}
@media (prefers-color-scheme:dark){:root{--bg:#080a14;--g-o1a:rgba(244,114,182,.7);--g-o1b:rgba(124,58,237,.8);--g-o2a:rgba(34,211,238,.55);--g-o2b:rgba(37,99,235,.75);--g-o3a:rgba(251,146,60,.6);--g-o3b:rgba(194,65,12,.8);--g-k1:rgba(124,58,237,.5);--g-k2:rgba(14,165,233,.34);--g-k3:rgba(37,99,235,.44);--g-k4:rgba(219,39,119,.36);--text:#eef0f8;--muted:#b0b8cf;--faint:#9aa3bc;--link:#b0bcfd;--soft:rgba(129,140,248,.2);--ring:rgba(129,140,248,.42);--good:#76eaa6;--good-bg:rgba(74,222,128,.14);--bad:#ffb4ab;--bad-bg:rgba(255,107,95,.16);--warn:#fcd34d;--warn-bg:rgba(251,191,36,.15);--good-fill:#32d583;--warn-fill:#fdb022;--bad-fill:#f97066;--a-card:.72;--a-nav:.8;--a-strong:.86;--glass:rgba(24,28,48,var(--a-card));--glass-nav:rgba(22,26,44,var(--a-nav));--glass-strong:rgba(22,26,44,var(--a-strong));--thin:rgba(255,255,255,.06);--field:rgba(255,255,255,.07);--pick:rgba(255,255,255,.15);--hi:rgba(255,255,255,.18);--sheen:rgba(255,255,255,.07);--rim-a:rgba(255,255,255,.3);--rim-b:rgba(255,255,255,.07);--rim-c:rgba(255,255,255,.04);--rim-d:rgba(255,255,255,.16);--line:rgba(255,255,255,.09);--line-strong:rgba(255,255,255,.18);--inset:inset 0 1px 2px rgba(0,0,0,.35);--switch-off:rgba(255,255,255,.2);--shadow:0 12px 34px -10px rgba(0,0,0,.65),0 2px 8px rgba(0,0,0,.3);--float:0 20px 50px -12px rgba(0,0,0,.75),0 4px 14px rgba(0,0,0,.35);--overlay:rgba(2,4,12,.55);--toast:rgba(52,60,92,.9)}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html{-webkit-text-size-adjust:100%;background:var(--bg)}
body{margin:0;color:var(--text);font:15px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Helvetica Neue","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
body::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:var(--mesh),var(--bg)}
h1,h2,h3,p{margin:0}
button,input,select,textarea{color:inherit;font:inherit}
button{cursor:pointer}
a{color:inherit}
.ic{display:block;flex:none}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}

.card,.tabs,.appbar,.savebar,.intro,.notice{-webkit-backdrop-filter:blur(24px) saturate(180%);backdrop-filter:blur(24px) saturate(180%)}
.sheet,.dialog{-webkit-backdrop-filter:blur(40px) saturate(190%);backdrop-filter:blur(40px) saturate(190%)}
.card,.intro,.notice{background:linear-gradient(180deg,var(--sheen),transparent 48%),var(--glass);box-shadow:var(--shadow)}
.tabs,.savebar{background:linear-gradient(180deg,var(--sheen),transparent 60%),var(--glass-nav);box-shadow:var(--float)}
.sheet,.dialog{background:linear-gradient(180deg,var(--sheen),transparent 40%),var(--glass-strong);box-shadow:var(--float)}
.lens{position:absolute;top:0;left:0;width:100%;height:100%;z-index:-1;border-radius:inherit;pointer-events:none}
.has-lens{isolation:isolate}
.has-lens{-webkit-backdrop-filter:none;backdrop-filter:none}
.card>.lens{border-top:0}
#glass-bg{position:fixed;top:0;left:0;width:100%;height:100%;z-index:-1;pointer-events:none}
.card,.sheet,.dialog,.notice{position:relative}
.card::before,.tabs::before,.savebar::before,.sheet::before,.dialog::before,.notice::before{content:"";position:absolute;inset:0;z-index:1;padding:1px;border-radius:inherit;pointer-events:none;background:linear-gradient(145deg,var(--rim-a),var(--rim-b) 38%,var(--rim-c) 68%,var(--rim-d));-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);mask-composite:exclude}

.shell{min-height:100vh}
.main{min-width:0;padding-bottom:calc(var(--tab-h) + env(safe-area-inset-bottom) + 110px)}
.appbar{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:12px;padding:calc(env(safe-area-inset-top) + 10px) max(18px,env(safe-area-inset-right)) 10px max(18px,env(safe-area-inset-left));background:var(--glass-nav);box-shadow:0 1px 0 var(--line)}
.brand{display:flex;flex:1;align-items:center;gap:11px;min-width:0}
.brand-text{min-width:0}
.app-name{font-size:16px;font-weight:700;letter-spacing:-.01em;line-height:1.25}
.sub{margin-top:1px;overflow:hidden;font-size:12px;line-height:1.3;color:var(--muted);text-overflow:ellipsis;white-space:nowrap}
.page-title{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.logo{display:grid;flex:none;place-items:center;width:36px;height:36px;border-radius:12px;background:radial-gradient(120% 120% at 25% 12%,rgba(255,255,255,.55),transparent 45%),linear-gradient(145deg,#38bdf8,#6366f1 55%,#c026d3);box-shadow:0 5px 14px -3px rgba(99,102,241,.6),inset 0 1px 0 rgba(255,255,255,.5);color:#fff}
.pill{display:inline-flex;flex:none;align-items:center;gap:7px;height:28px;padding:0 12px;border:1px solid var(--line);border-radius:999px;background:var(--thin);color:var(--muted);font-size:12px;font-weight:600}
.pill::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor;box-shadow:0 0 7px currentColor}
.pill.good{border-color:transparent;background:var(--good-bg);color:var(--good)}
.pill.bad{border-color:transparent;background:var(--bad-bg);color:var(--bad)}
.pill.warn{border-color:transparent;background:var(--warn-bg);color:var(--warn)}
.page{max-width:760px;margin:0 auto;padding:18px max(16px,env(safe-area-inset-right)) 0 max(16px,env(safe-area-inset-left))}
.slot+.slot{margin-top:16px}

.tabs{position:fixed;right:max(12px,env(safe-area-inset-right));bottom:calc(10px + env(safe-area-inset-bottom));left:max(12px,env(safe-area-inset-left));z-index:6;max-width:560px;margin:0 auto;display:flex;gap:2px;padding:6px;border-radius:32px}
.side-brand{display:none}
.tab{position:relative;display:flex;flex:1;flex-direction:column;align-items:center;gap:1px;min-width:0;padding:6px 0 5px;border:0;border-radius:26px;background:none;color:var(--muted);font-size:11px;font-weight:600;transition:background-color .2s,color .2s}
.tab .ico{display:grid;place-items:center;width:30px;height:26px}
.tab[aria-current=page]{background:linear-gradient(180deg,var(--sheen),transparent),var(--pick);box-shadow:0 2px 8px -2px rgba(30,40,90,.28),inset 0 1px 0 var(--hi);color:var(--link)}

.card{overflow:hidden;border-radius:24px}
.card>*+*{border-top:1px solid var(--line)}
.card-head{display:flex;align-items:center;gap:12px;padding:16px 18px}
.card-head h2{font-size:17px;font-weight:650;letter-spacing:-.01em;line-height:1.3}
.card-head.click{cursor:pointer;-webkit-user-select:none;user-select:none}
.hint{margin-top:2px;font-size:13px;line-height:1.4;color:var(--muted);overflow-wrap:anywhere;white-space:pre-line}
.grow{flex:1;min-width:0}
.foot{padding:12px 18px 14px;background:var(--thin);font-size:12.5px;line-height:1.55;color:var(--muted);white-space:pre-line}
.chev{display:grid;flex:none;color:var(--faint);transition:transform .2s}
.card.open .chev{transform:rotate(90deg)}

.list>*+*{border-top:1px solid var(--line)}
.list.boxed{overflow:hidden;border:1px solid var(--line);border-radius:18px;background:var(--thin)}
.row{display:flex;align-items:center;gap:12px;width:100%;min-height:52px;margin:0;padding:11px 18px}
button.row{border:0;background:none;text-align:left}
.row.block{display:block}
.row.wait{gap:10px;font-size:14px;color:var(--muted)}
.row.pick,.row.tpl{min-height:48px;font-size:15px;overflow-wrap:anywhere}
.row.pick:active,.row.tpl:active{background:var(--thin)}
.row.tpl .chev{margin-left:auto}
.row.link-row{justify-content:center;font-size:14px;font-weight:600;color:var(--link)}
.row.disclosure{cursor:pointer;-webkit-user-select:none;user-select:none}
.row.disclosure[aria-expanded=true] .chev{transform:rotate(90deg)}
.sublabel{margin-bottom:6px;font-size:13px;font-weight:600;color:var(--muted)}
.row.block .hint{margin-top:6px}
.group-title{margin:18px 6px 8px;font-size:12px;font-weight:600;letter-spacing:.02em;color:var(--muted)}
.sheet-body>.group-title:first-child{margin-top:0}
.label{flex:none;font-weight:500}
.row>.label{flex:0 0 7.2em}
.value{flex:1;min-width:0;text-align:right;color:var(--muted);overflow-wrap:anywhere;white-space:pre-line}
.value.good{color:var(--good)}
.value.bad{color:var(--bad)}
.row input[type=text],.search{display:block;flex:1;width:100%;min-width:0;height:44px;padding:0 14px;border:1px solid var(--line-strong);border-radius:14px;outline:0;background:var(--field);box-shadow:var(--inset);color:var(--text);font-size:16px;-webkit-appearance:none;appearance:none;transition:border-color .15s,box-shadow .15s}
.search{margin:0 0 12px}
input.secret{-webkit-text-security:disc}
input::placeholder,textarea::placeholder{color:var(--faint)}
input:focus,textarea:focus{border-color:var(--accent);box-shadow:var(--inset),0 0 0 4px var(--ring)}
textarea{display:block;width:100%;min-height:48px;padding:11px 14px;border:1px solid var(--line-strong);border-radius:14px;outline:0;resize:vertical;background:var(--field);box-shadow:var(--inset);color:var(--text);font-size:16px;line-height:1.5;-webkit-appearance:none;appearance:none;transition:border-color .15s,box-shadow .15s}
textarea[readonly]{color:var(--muted)}
.row.slider{padding-top:12px;padding-bottom:6px}
.slider-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
input[type=range]{-webkit-appearance:none;appearance:none;display:block;width:100%;height:36px;margin:0;padding:0;border:0;background:transparent;cursor:pointer}
input[type=range]:focus,input[type=range]:focus-visible{box-shadow:none}
input[type=range]:disabled{opacity:.45;cursor:default}
input[type=range]::-webkit-slider-runnable-track{height:6px;border-radius:3px;background:linear-gradient(90deg,var(--accent) var(--p,50%),var(--line-strong) var(--p,50%))}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:38px;height:26px;margin-top:-10px;border:0;border-radius:13px;background:linear-gradient(180deg,#fff,#eef0f8);box-shadow:0 2px 8px rgba(20,30,70,.35),0 0 0 .5px rgba(20,30,70,.12)}
input[type=range]::-moz-range-track{height:6px;border-radius:3px;background:linear-gradient(90deg,var(--accent) var(--p,50%),var(--line-strong) var(--p,50%))}
input[type=range]::-moz-range-thumb{width:38px;height:26px;border:0;border-radius:13px;background:linear-gradient(180deg,#fff,#eef0f8);box-shadow:0 2px 8px rgba(20,30,70,.35)}

.row.chevron{position:relative;padding-right:46px}
.row.chevron .value{color:var(--text);font-weight:500}
.row.chevron::after{content:"";position:absolute;top:50%;right:22px;width:8px;height:8px;margin-top:-6px;border-right:2px solid var(--faint);border-bottom:2px solid var(--faint);transform:rotate(45deg)}
.row.chevron select{position:absolute;inset:0;width:100%;height:100%;border:0;opacity:0;font-size:16px;-webkit-appearance:none;appearance:none}

.btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:8px;height:44px;padding:0 20px;border:1px solid var(--line);border-radius:999px;background:linear-gradient(180deg,var(--sheen),transparent),var(--pick);box-shadow:0 1px 3px rgba(30,40,90,.1),inset 0 1px 0 var(--hi);color:var(--text);font-size:15px;font-weight:600;text-decoration:none;white-space:nowrap;transition:transform .12s,filter .12s}
.btn:active{transform:scale(.97);filter:brightness(.96)}
.btn.primary{border-color:rgba(255,255,255,.3);background:linear-gradient(180deg,var(--accent-top),var(--accent-bot));box-shadow:0 8px 18px -6px rgba(64,72,216,.6),inset 0 1px 0 rgba(255,255,255,.4);color:var(--on-accent)}
.btn.primary:active{filter:brightness(.92)}
.btn.danger{color:var(--bad)}
.btn.small{height:34px;padding:0 14px;font-size:13px}
.btn.small::after,.link::after{content:"";position:absolute;inset:-6px}
.btn:disabled{opacity:.5;cursor:default}
.row.actions{flex-wrap:wrap;gap:10px}
.row.actions .btn{flex:1 1 130px}
.link{position:relative;flex:none;padding:6px 4px 6px 8px;border:0;background:none;color:var(--link);font-size:14px;font-weight:600}
.link:active{opacity:.6}

.badge{display:inline-flex;flex:none;align-items:center;height:24px;padding:0 10px;border:1px solid var(--line);border-radius:999px;background:var(--thin);color:var(--muted);font-size:12px;font-weight:600;white-space:nowrap}
.badge.good{border-color:transparent;background:var(--good-bg);color:var(--good)}
.badge.bad{border-color:transparent;background:var(--bad-bg);color:var(--bad)}
.badge.accent{border-color:transparent;background:var(--soft);color:var(--link)}
.chip{display:grid;flex:none;place-items:center;width:38px;height:38px;border-radius:13px;background:linear-gradient(160deg,var(--sheen),transparent 70%),var(--soft);box-shadow:0 1px 3px rgba(30,40,90,.12),inset 0 1px 0 var(--hi);color:var(--link)}
.chip.muted{background:var(--thin);color:var(--faint)}
.chip.good{background:linear-gradient(160deg,var(--sheen),transparent 70%),var(--good-bg);color:var(--good)}
.chip.bad{background:linear-gradient(160deg,var(--sheen),transparent 70%),var(--bad-bg);color:var(--bad)}

.hero{display:flex;align-items:center;gap:14px;padding:18px}
.hero .chip{width:48px;height:48px;border-radius:16px}
.eyebrow{font-size:12px;font-weight:600;letter-spacing:.02em;color:var(--muted)}
.big{margin-top:2px;font-size:21px;font-weight:700;letter-spacing:-.015em;line-height:1.25;overflow-wrap:anywhere}
.banner{display:flex;align-items:flex-start;gap:10px;padding:12px 18px;font-size:14px}
.banner.bad{background:var(--bad-bg);color:var(--bad)}
.banner .ic{margin-top:2px}

.stats{display:grid;grid-template-columns:1fr 1fr}
.tile{padding:15px 18px;border-bottom:1px solid var(--line)}
.tile:nth-child(odd){border-right:1px solid var(--line)}
.tile:nth-last-child(-n+2){border-bottom:0}
.tile .k{font-size:12px;font-weight:500;color:var(--muted)}
.tile .v{margin-top:4px;font-size:26px;font-weight:700;letter-spacing:-.02em;line-height:1.2;overflow-wrap:anywhere}
.tile .s{margin-top:4px;font-size:12px;line-height:1.4;color:var(--muted)}
.meter{display:block;margin-top:8px}
.meter .track{fill:var(--line-strong)}
.meter .fill.good{fill:var(--good-fill)}
.meter .fill.warn{fill:var(--warn-fill)}
.meter .fill.bad{fill:var(--bad-fill)}

.row.log{align-items:flex-start}
.l1{font-size:14px;font-weight:600}
.l2{margin-top:1px;font-size:12.5px;color:var(--muted);overflow-wrap:anywhere}
.err{margin-top:4px;font-size:12.5px;color:var(--bad);overflow-wrap:anywhere}
.empty{padding:30px 20px;font-size:14px;text-align:center;color:var(--muted)}
.empty .t{margin-bottom:4px;font-size:15px;font-weight:600;color:var(--text)}

.intro{padding:14px 18px;border:1px solid var(--line);border-radius:22px;background:linear-gradient(0deg,var(--soft),var(--soft)),var(--glass);font-size:13.5px;line-height:1.6}
.explain{display:grid;gap:8px;padding:12px 18px 18px}
.explain .summary{font-size:14px}
.explain .state{padding:10px 13px;border:1px solid transparent;border-radius:14px;background:var(--thin);font-size:13.5px;line-height:1.5;color:var(--muted)}
.explain .state.active{border-color:var(--ring);background:var(--soft);color:var(--text)}
.switch{position:relative;flex:none;width:52px;height:32px;padding:0;border:0;border-radius:999px;background:var(--switch-off);box-shadow:inset 0 0 0 1px var(--line),inset 0 1px 3px rgba(30,40,90,.14);transition:background-color .22s}
.switch::after{content:"";position:absolute;inset:-6px -4px}
.switch[aria-checked=true]{background:linear-gradient(180deg,#3fcf86,#1fa65b);box-shadow:inset 0 0 0 1px rgba(255,255,255,.25),0 4px 12px -4px rgba(31,166,91,.6)}
.knob{position:absolute;top:2px;left:2px;width:28px;height:28px;border-radius:50%;background:linear-gradient(180deg,#fff,#eef0f8);box-shadow:0 2px 6px rgba(20,30,70,.3),0 0 0 .5px rgba(20,30,70,.1);transition:transform .22s cubic-bezier(.3,1.3,.5,1)}
.switch[aria-checked=true] .knob{transform:translateX(20px)}

.segmented{display:flex;flex:1;padding:3px;border:1px solid var(--line);border-radius:999px;background:var(--thin);box-shadow:var(--inset)}
.segmented button{flex:1;height:34px;border:0;border-radius:999px;background:none;color:var(--muted);font-size:13px;font-weight:600;transition:background-color .15s}
.segmented button[aria-pressed=true]{background:linear-gradient(180deg,var(--sheen),transparent),var(--pick);box-shadow:0 1px 3px rgba(30,40,90,.2),inset 0 1px 0 var(--hi);color:var(--text)}

.result .meta{margin-bottom:6px;font-size:12.5px;font-weight:600}
.result.good .meta{color:var(--good)}
.result.bad .meta{color:var(--bad)}
.result .reply{white-space:pre-wrap;overflow-wrap:anywhere;-webkit-user-select:text;user-select:text}
.result.bad .reply{color:var(--bad)}
.result img{display:block;max-width:100%;height:auto;margin-top:10px;border-radius:14px}
.spin{flex:none;width:16px;height:16px;border:2px solid var(--line-strong);border-top-color:var(--link);border-radius:50%;animation:spin .8s linear infinite}
.btn.primary .spin{border-color:rgba(255,255,255,.35);border-top-color:#fff}
@keyframes spin{to{transform:rotate(360deg)}}

.savebar{position:fixed;bottom:calc(var(--tab-h) + env(safe-area-inset-bottom) + 12px);left:50%;z-index:8;display:flex;align-items:center;gap:10px;width:calc(100% - 24px);max-width:520px;padding:10px 10px 10px 20px;border-radius:26px;opacity:0;pointer-events:none;transform:translate(-50%,140%);transition:transform .28s cubic-bezier(.2,.9,.3,1),opacity .2s}
.savebar.show{opacity:1;pointer-events:auto;transform:translate(-50%,0)}
.savebar .count{flex:1;font-size:14px;font-weight:600}
.toast{position:fixed;top:calc(env(safe-area-inset-top) + 14px);left:50%;z-index:30;width:max-content;max-width:calc(100% - 32px);padding:11px 18px;border-radius:22px;background:var(--toast);-webkit-backdrop-filter:blur(20px) saturate(160%);backdrop-filter:blur(20px) saturate(160%);box-shadow:var(--float),inset 0 1px 0 rgba(255,255,255,.16);color:#fff;font-size:14px;font-weight:500;text-align:center;white-space:pre-line;opacity:0;pointer-events:none;transform:translate(-50%,-10px);transition:opacity .2s,transform .2s}
.toast.show{opacity:1;transform:translate(-50%,0)}
.toast.bad{background:rgba(180,35,24,.92)}

.mask{position:fixed;inset:0;z-index:20;display:flex;justify-content:center;background:var(--overlay);animation:dim .22s ease-out}
.mask.bottom{align-items:flex-end}
.mask.center{align-items:center;padding:24px}
.dialog{width:100%;max-width:344px;padding:22px;border-radius:30px;animation:pop .26s cubic-bezier(.2,.9,.3,1.1)}
.dialog h3{font-size:17px;font-weight:700}
.dialog p{margin-top:8px;font-size:14px;color:var(--muted);white-space:pre-line}
.dialog .actions{display:flex;gap:10px;margin-top:20px}
.dialog .actions .btn{flex:1}
.sheet{display:flex;flex-direction:column;width:100%;max-width:560px;max-height:86%;border-radius:32px 32px 0 0;animation:rise .3s cubic-bezier(.2,.9,.3,1)}
.sheet-head{position:relative;display:flex;align-items:center;justify-content:space-between;padding:24px 20px 10px}
.sheet-head::before{content:"";position:absolute;top:9px;left:50%;width:38px;height:5px;margin-left:-19px;border-radius:3px;background:var(--faint);opacity:.45}
.sheet-head strong{font-size:17px}
.sheet-body{padding:0 18px calc(18px + env(safe-area-inset-bottom));overflow:auto;-webkit-overflow-scrolling:touch}
.sheet-note{padding:8px 0;font-size:14px;white-space:pre-line}
.sheet-note.bad{color:var(--bad)}
@keyframes dim{from{background-color:transparent}}
@keyframes rise{from{opacity:0;transform:translateY(36px)}}
@keyframes pop{from{opacity:0;transform:scale(.94)}}

.notice{display:block;width:calc(100% - 32px);max-width:420px;margin:calc(env(safe-area-inset-top) + 14vh) auto 24px;padding:36px 28px 28px;border-radius:32px;text-align:center}
.notice .logo{width:60px;height:60px;margin:0 auto 18px;border-radius:20px}
.notice .logo svg{width:28px;height:28px}
.notice h1{font-size:22px;font-weight:700;letter-spacing:-.01em}
.notice p{margin-top:10px;color:var(--muted);white-space:pre-line}
.notice .btn{margin-top:22px}
.notice .foot{padding:0;background:none;margin-top:18px;font-size:13px}

@media (min-width:600px){
.mask.bottom{align-items:center;padding:24px}
.sheet{border-radius:32px;animation-name:pop}
.sheet-head{padding-top:20px}
.sheet-head::before{display:none}
.row.actions .btn{flex:0 1 auto;min-width:140px}
.stats{grid-template-columns:repeat(4,1fr)}
.tile,.tile:nth-child(odd),.tile:nth-last-child(-n+2){border-top:0;border-right:1px solid var(--line);border-bottom:0}
.tile:last-child{border-right:0}
}
@media (min-width:900px){
.shell{display:flex}
.tabs{position:sticky;top:14px;right:auto;bottom:auto;left:auto;flex:none;flex-direction:column;align-self:flex-start;gap:4px;width:var(--side-w);height:calc(100vh - 28px);margin:14px 0 14px max(14px,env(safe-area-inset-left));padding:18px 12px;border-radius:30px}
.side-brand{display:flex;align-items:center;gap:10px;padding:2px 10px 18px;font-size:16px;font-weight:700}
.tab{flex:none;flex-direction:row;gap:12px;padding:10px 14px;border-radius:18px;font-size:14px}
.tab .ico{width:auto;height:auto}
.main{flex:1;padding-bottom:48px}
.appbar{padding:18px 32px 14px}
.brand{display:none}
.page-title{position:static;flex:1;width:auto;height:auto;margin:0;overflow:visible;clip:auto;font-size:22px;font-weight:700;letter-spacing:-.015em}
.page{max-width:880px;padding:10px 32px 0}
.savebar{bottom:24px;left:calc(50% + (var(--side-w) + 14px) / 2)}
}
@media (hover:hover) and (pointer:fine){
input,textarea,.row input[type=text],.search{font-size:14px}
.btn:hover{filter:brightness(1.04)}
.btn.primary:hover{filter:brightness(1.1)}
.tab:not([aria-current=page]):hover{background:var(--thin)}
.link:hover{text-decoration:underline}
.card-head.click:hover{background:var(--thin)}
.row.pick:hover,.row.tpl:hover,.row.disclosure:hover{background:var(--thin)}
}
@supports not ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px))){:root{--a-card:.92;--a-nav:.94;--a-strong:.97}}
@media (prefers-contrast:more){:root{--a-card:.92;--a-nav:.94;--a-strong:.97;--line:rgba(30,40,90,.4);--line-strong:rgba(30,40,90,.55)}}
@media (prefers-contrast:more) and (prefers-color-scheme:dark){:root{--line:rgba(255,255,255,.4);--line-strong:rgba(255,255,255,.6)}}
@media (prefers-reduced-transparency:reduce){:root{--a-card:1;--a-nav:1;--a-strong:1}.card,.tabs,.appbar,.savebar,.sheet,.dialog,.intro,.notice,.toast{-webkit-backdrop-filter:none;backdrop-filter:none}}
@media (forced-colors:active){.card,.tabs,.savebar,.sheet,.dialog,.notice,.btn,.pill,.badge{border:1px solid CanvasText;-webkit-backdrop-filter:none;backdrop-filter:none}.card::before,.tabs::before,.savebar::before,.sheet::before,.dialog::before,.notice::before{display:none}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;
