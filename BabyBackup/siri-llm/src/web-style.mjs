/**
 * 设置面板的样式：默认采用原生 CSS 高斯模糊半透明磨砂卡片与自然冷暖柔光动态背景，可选纯色分组列表的简约主题，并与 Safari 顶栏和底栏自然衔接。
 * 手机上底部是固定贴底标签栏，宽屏（电脑、iPad 横屏）左边是侧栏；全程跟随浏览器的浅色 / 深色模式自动切换；
 * 适配刘海和底部横条（安全区域）。输入框字号不小于 16px，否则 iOS 一点输入框就会放大页面。
 *
 * 可读性优先：正文和背景的对比度不低于 4.5:1；
 * 系统要求「降低透明度」「提高对比度」或浏览器不支持背景模糊时，退回接近不透明的卡片；「减少动态效果」时不播动画。
 *
 * 页面的内容安全策略不允许 style 属性和外部资源，所以样式全在这里，颜色全用变量。
 */
export const STYLE = `
:root{color-scheme:light dark;--bg:#eef2f6;--appbar-bg:rgba(238,242,246,.72);--tabbar-bg:rgba(244,247,250,.76);--g-o1a:rgba(96,165,250,.52);--g-o1b:rgba(147,197,253,.32);--g-o2a:rgba(251,176,124,.48);--g-o2b:rgba(253,210,168,.28);--g-k1:rgba(110,212,190,.38);--g-k2:rgba(132,182,250,.36);--g-k3:rgba(248,196,152,.32);--mesh:radial-gradient(circle clamp(120px,32vmin,230px) at 82% 22%,var(--g-o1a) 0,var(--g-o1b) 52%,transparent 74%),radial-gradient(circle clamp(130px,35vmin,250px) at 16% 64%,var(--g-o2a) 0,var(--g-o2b) 54%,transparent 76%),radial-gradient(circle 38vmax at 18% 26%,var(--g-k1),transparent 64%),radial-gradient(circle 38vmax at 84% 72%,var(--g-k2),transparent 64%),radial-gradient(circle 36vmax at 52% 46%,var(--g-k3),transparent 62%);--text:#12151a;--muted:#454b55;--faint:#606773;--accent:#0066cc;--accent-top:#1961bc;--accent-bot:#1556a8;--on-accent:#fff;--link:#0056b3;--soft:rgba(0,102,204,.1);--ring:rgba(0,102,204,.24);--good:#065f38;--good-bg:rgba(22,163,74,.13);--bad:#9c1910;--bad-bg:rgba(220,38,38,.1);--warn:#6e3700;--warn-bg:rgba(217,119,6,.15);--good-fill:#248a3d;--warn-fill:#c93400;--bad-fill:#d70015;--a-card:.56;--a-nav:.7;--a-strong:.82;--glass:rgba(255,255,255,var(--a-card));--glass-nav:rgba(250,252,255,var(--a-nav));--glass-strong:rgba(255,255,255,var(--a-strong));--thin:rgba(15,23,42,.045);--field:rgba(255,255,255,.46);--pick:rgba(255,255,255,.84);--btn-bg:rgba(255,255,255,.52);--btn-line:rgba(15,23,42,.1);--btn-pri-line:rgba(12,56,118,.2);--chip-bg:rgba(255,255,255,.5);--chip-fg:#222730;--hi:rgba(255,255,255,.45);--sheen:rgba(255,255,255,.16);--rim-a:rgba(255,255,255,.68);--rim-b:rgba(255,255,255,.28);--rim-c:rgba(15,23,42,.06);--rim-d:rgba(255,255,255,.42);--line:rgba(15,23,42,.08);--line-strong:rgba(15,23,42,.15);--switch-off:rgba(120,126,138,.25);--shadow:0 6px 24px -8px rgba(15,23,42,.08),0 1px 2px rgba(15,23,42,.03);--float:0 12px 32px -8px rgba(15,23,42,.15),0 2px 6px rgba(15,23,42,.05);--overlay:rgba(15,19,26,.32);--toast:rgba(24,27,34,.86);--tab-h:54px;--side-w:228px}
@media (prefers-color-scheme:dark){:root{--bg:#0f131a;--appbar-bg:rgba(15,19,26,.72);--tabbar-bg:rgba(18,22,30,.78);--g-o1a:rgba(45,112,238,.4);--g-o1b:rgba(29,78,216,.24);--g-o2a:rgba(214,114,58,.32);--g-o2b:rgba(168,78,36,.18);--g-k1:rgba(20,148,132,.3);--g-k2:rgba(52,108,212,.28);--g-k3:rgba(168,104,56,.22);--text:#f2f4f8;--muted:#a8b0be;--faint:#8e97a6;--accent:#2f81f7;--accent-top:#1f63c6;--accent-bot:#1b58b2;--on-accent:#fff;--link:#63adff;--soft:rgba(47,129,247,.16);--ring:rgba(47,129,247,.32);--good:#5de38c;--good-bg:rgba(48,209,88,.15);--bad:#ffa89e;--bad-bg:rgba(255,69,58,.15);--warn:#ffdc7a;--warn-bg:rgba(255,159,10,.17);--good-fill:#30d158;--warn-fill:#ff9f0a;--bad-fill:#ff453a;--a-card:.56;--a-nav:.72;--a-strong:.84;--glass:rgba(24,29,39,var(--a-card));--glass-nav:rgba(20,25,34,var(--a-nav));--glass-strong:rgba(28,33,44,var(--a-strong));--thin:rgba(255,255,255,.055);--field:rgba(255,255,255,.065);--pick:rgba(255,255,255,.13);--btn-bg:rgba(255,255,255,.08);--btn-line:rgba(255,255,255,.11);--btn-pri-line:rgba(148,189,255,.18);--chip-bg:rgba(255,255,255,.075);--chip-fg:#d4dae4;--hi:rgba(255,255,255,.1);--sheen:rgba(255,255,255,.04);--rim-a:rgba(255,255,255,.16);--rim-b:rgba(255,255,255,.07);--rim-c:rgba(255,255,255,.04);--rim-d:rgba(255,255,255,.1);--line:rgba(255,255,255,.085);--line-strong:rgba(255,255,255,.16);--switch-off:rgba(255,255,255,.22);--shadow:0 8px 26px -8px rgba(0,0,0,.45),0 1px 2px rgba(0,0,0,.25);--float:0 14px 36px -8px rgba(0,0,0,.6),0 3px 10px rgba(0,0,0,.3);--overlay:rgba(0,0,0,.52);--toast:rgba(32,37,48,.88)}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html{-webkit-text-size-adjust:100%;background-color:var(--bg);overflow-x:clip}
body{margin:0;min-height:100vh;background-color:var(--bg);color:var(--text);font:15px/1.48 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Helvetica Neue","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
body::before,body::after{content:"";position:fixed;inset:-14%;z-index:0;pointer-events:none;will-change:transform;-webkit-mask-image:linear-gradient(180deg,transparent 0,#000 13%);mask-image:linear-gradient(180deg,transparent 0,#000 13%)}
body::before{background:var(--mesh);animation:ambientA 16s ease-in-out infinite alternate}
body::after{background:radial-gradient(circle 28vmax at 74% 36%,var(--g-o1a),transparent 66%),radial-gradient(circle 30vmax at 24% 62%,var(--g-o2a),transparent 68%),radial-gradient(circle 26vmax at 56% 82%,var(--g-k1),transparent 66%);opacity:.85;animation:ambientB 22s ease-in-out infinite alternate-reverse}
#app,#layer,.notice{position:relative;z-index:1}
@keyframes ambientA{0%{transform:translate3d(-5%,-3%,0) scale(1)}50%{transform:translate3d(4%,3%,0) scale(1.06)}100%{transform:translate3d(-2%,5%,0) scale(1.03)}}
@keyframes ambientB{0%{transform:translate3d(4%,3%,0) scale(1.04)}50%{transform:translate3d(-5%,-2%,0) scale(.97)}100%{transform:translate3d(3%,-4%,0) scale(1.05)}}
h1,h2,h3,p{margin:0}
button,input,select,textarea{color:inherit;font:inherit}
button{cursor:pointer}
a{color:inherit}
.ic{display:block;flex:none}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}

.card,.tabs,.savebar,.notice{-webkit-backdrop-filter:blur(28px) saturate(170%);backdrop-filter:blur(28px) saturate(170%)}
.sheet,.dialog{-webkit-backdrop-filter:blur(42px) saturate(175%);backdrop-filter:blur(42px) saturate(175%)}
.card,.notice{background:linear-gradient(180deg,var(--sheen),transparent 42%),var(--glass);box-shadow:var(--shadow)}
.savebar{background:linear-gradient(180deg,var(--sheen),transparent 52%),var(--glass-nav);box-shadow:var(--float)}
.sheet,.dialog{background:linear-gradient(180deg,var(--sheen),transparent 36%),var(--glass-strong);box-shadow:var(--float)}
.card,.sheet,.dialog,.notice{position:relative}
.card::before,.tabs::before,.savebar::before,.sheet::before,.dialog::before,.notice::before{content:"";position:absolute;inset:0;z-index:1;padding:1px;border-radius:inherit;pointer-events:none;background:linear-gradient(155deg,var(--rim-a),var(--rim-b) 40%,var(--rim-c) 72%,var(--rim-d));-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);mask-composite:exclude}
.tabs::before{display:none}

.shell{min-height:100vh}
.main{min-width:0;padding-bottom:calc(var(--tab-h) + env(safe-area-inset-bottom) + 84px)}
.appbar{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:12px;padding:calc(env(safe-area-inset-top) + 8px) max(16px,env(safe-area-inset-right)) 9px max(16px,env(safe-area-inset-left));background:transparent;box-shadow:none;transition:background-color .2s,box-shadow .2s}
html.scrolled .appbar{background:var(--appbar-bg);-webkit-backdrop-filter:blur(26px) saturate(170%);backdrop-filter:blur(26px) saturate(170%);box-shadow:0 .5px 0 var(--line-strong)}
.brand{display:flex;flex:1;align-items:center;gap:10px;min-width:0}
.brand-text{min-width:0}
.app-name{font-size:15.5px;font-weight:600;letter-spacing:-.01em;line-height:1.25}
.sub{margin-top:1px;overflow:hidden;font-size:12px;line-height:1.3;color:var(--muted);text-overflow:ellipsis;white-space:nowrap}
.page-title{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.logo{display:grid;flex:none;place-items:center;width:32px;height:32px;border-radius:8px;background:var(--accent-top);color:#fff}
picture.logo,img.logo{display:block;flex:none;width:32px;height:32px;padding:0;border-radius:7.5px;background:none;box-shadow:0 .5px 2px rgba(0,0,0,.14);overflow:hidden;object-fit:cover}
picture.logo>img{display:block;width:100%;height:100%;object-fit:cover}
.pill{display:inline-flex;flex:none;align-items:center;gap:6px;height:24px;padding:0 2px;border:0;background:none;color:var(--muted);font-size:12.5px;font-weight:500}
.pill::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.pill.good{color:var(--good)}
.pill.bad{color:var(--bad)}
.pill.warn{color:var(--warn)}
.page{position:relative;max-width:740px;margin:0 auto;padding:10px max(16px,env(safe-area-inset-right)) 0 max(16px,env(safe-area-inset-left))}
.page::before{content:"";position:absolute;inset:8px 0 -24px;z-index:-1;pointer-events:none;background:radial-gradient(circle 170px at 14% 18%,var(--g-o1a),transparent 72%),radial-gradient(circle 190px at 86% 46%,var(--g-o2a),transparent 72%),radial-gradient(circle 180px at 22% 78%,var(--g-k1),transparent 72%),radial-gradient(circle 160px at 78% 92%,var(--g-k2),transparent 72%);filter:blur(22px);opacity:.9}
.slot+.slot{margin-top:12px}

.tabs{position:fixed;right:0;bottom:0;left:0;z-index:6;display:flex;justify-content:center;gap:0;padding:4px max(8px,env(safe-area-inset-right)) calc(3px + env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left));border-top:.5px solid var(--line-strong);border-radius:0;background:var(--tabbar-bg);box-shadow:none}
.side-brand{display:none}
.tab{position:relative;display:flex;flex:1;max-width:112px;flex-direction:column;align-items:center;gap:1px;min-width:0;padding:3px 0 2px;border:0;border-radius:0;background:none;color:var(--faint);font-size:10.5px;font-weight:500;transition:color .15s}
.tab .ico{display:grid;place-items:center;width:28px;height:24px}
.tab .ico svg{width:20px;height:20px}
.tab:active{opacity:.68}
.tab[aria-current=page]{background:none;box-shadow:none;color:var(--link);font-weight:600}

.card{overflow:hidden;border-radius:14px}
.card>*+*{border-top:.5px solid var(--line)}
.card-head{display:flex;align-items:center;gap:11px;padding:13px 16px 11px}
.card-head h2{font-size:15px;font-weight:600;letter-spacing:-.008em;line-height:1.3}
.card-head.click{cursor:pointer;-webkit-user-select:none;user-select:none}
.hint{margin-top:2px;font-size:12.5px;line-height:1.42;color:var(--muted);overflow-wrap:anywhere;white-space:pre-line}
.grow{flex:1;min-width:0}
.foot{padding:10px 16px 12px;background:transparent;font-size:12px;line-height:1.52;color:var(--muted);white-space:pre-line}
.chev{display:grid;flex:none;color:var(--faint);transition:transform .2s cubic-bezier(.22,1,.36,1)}
.card.open .chev{transform:rotate(90deg)}

.list>*+*{border-top:.5px solid var(--line)}
.list.boxed{overflow:hidden;border:.5px solid var(--line-strong);border-radius:11px;background:var(--thin)}
.row{display:flex;align-items:center;gap:12px;width:100%;min-height:48px;margin:0;padding:8px 16px}
button.row{border:0;background:none;text-align:left}
.row.block{display:block;padding:11px 16px}
.row.wait{gap:10px;font-size:13.5px;color:var(--muted)}
.row.pick,.row.tpl{min-height:46px;font-size:14.5px;overflow-wrap:anywhere}
.row.pick:active,.row.tpl:active{background:var(--thin)}
.row.tpl .chev{margin-left:auto}
.row.link-row{justify-content:center;font-size:13.5px;font-weight:500;color:var(--link)}
.row.disclosure{cursor:pointer;-webkit-user-select:none;user-select:none}
.row.disclosure[aria-expanded=true] .chev{transform:rotate(90deg)}
.sublabel{margin-bottom:6px;font-size:12.5px;font-weight:500;color:var(--muted)}
.row.block .hint{margin-top:6px}
.group-title{margin:16px 4px 6px;font-size:12px;font-weight:500;color:var(--muted)}
.sheet-body>.group-title:first-child{margin-top:0}
.label{flex:none;font-size:14.5px;font-weight:400}
.row>.label{flex:0 0 6.8em}
.value{flex:1;min-width:0;text-align:right;font-size:14.5px;color:var(--muted);overflow-wrap:anywhere;white-space:pre-line}
.value.good{color:var(--good)}
.value.bad{color:var(--bad)}
.row input[type=text],.search{display:block;flex:1;width:100%;min-width:0;height:44px;padding:0 2px;border:0;border-radius:0;outline:0;background:transparent;color:var(--text);font-size:16px;-webkit-appearance:none;appearance:none}
.row input[type=text]{margin:-6px 0}
.search{margin:0 0 12px;padding:0 12px;border:.5px solid var(--line-strong);border-radius:9px;background:var(--field)}
input.secret{-webkit-text-security:disc}
input::placeholder,textarea::placeholder{color:var(--faint)}
.search:focus,textarea:focus{border-color:var(--accent);box-shadow:0 0 0 2.5px var(--ring)}
textarea{display:block;width:100%;min-height:48px;padding:10px 12px;border:.5px solid var(--line-strong);border-radius:9px;outline:0;resize:vertical;background:var(--field);color:var(--text);font-size:16px;line-height:1.5;-webkit-appearance:none;appearance:none;transition:border-color .15s,box-shadow .15s}
textarea[readonly]{color:var(--muted)}

.row.chevron{position:relative;padding-right:38px}
.row.chevron .value{color:var(--text)}
.row.chevron::after{content:"";position:absolute;top:50%;right:18px;width:7px;height:7px;margin-top:-5px;border-right:1.6px solid var(--faint);border-bottom:1.6px solid var(--faint);transform:rotate(45deg)}
.row.chevron select{position:absolute;inset:0;width:100%;height:100%;border:0;opacity:0;font-size:16px;-webkit-appearance:none;appearance:none}

.btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:7px;height:44px;padding:0 16px;border:.5px solid var(--btn-line);border-radius:9px;background:var(--btn-bg);color:var(--text);font-size:14.5px;font-weight:500;text-decoration:none;white-space:nowrap;transition:background-color .14s,opacity .14s}
.btn.iconic{padding:0 33px 0 10px}
.btn:active{opacity:.74}
.btn.primary{border-color:var(--btn-pri-line);background:linear-gradient(180deg,var(--accent-top),var(--accent-bot));color:var(--on-accent);font-weight:600}
.btn.danger{color:var(--bad)}
.btn.small{height:32px;padding:0 12px;border-radius:7.5px;font-size:13px}
.btn.small.iconic{padding:0 31px 0 8px}
.btn.small::after,.link::after{content:"";position:absolute;inset:-6px}
.btn:disabled{opacity:.45;cursor:default}
.row.actions{flex-wrap:wrap;gap:10px;padding:11px 16px}
.row.actions .btn{flex:1 1 124px}
.link{position:relative;flex:none;padding:6px 2px 6px 8px;border:0;background:none;color:var(--link);font-size:14px;font-weight:500}
.link:active{opacity:.55}

.badge{display:inline-flex;flex:none;align-items:center;height:21px;padding:0 7px;border:0;border-radius:5.5px;background:var(--thin);color:var(--muted);font-size:11.5px;font-weight:500;white-space:nowrap}
.badge.good{background:var(--good-bg);color:var(--good)}
.badge.bad{background:var(--bad-bg);color:var(--bad)}
.badge.accent{background:var(--soft);color:var(--link)}
.chip{display:grid;flex:none;place-items:center;width:32px;height:32px;border:0;border-radius:8px;background:var(--chip-bg);color:var(--chip-fg)}
.chip svg{width:18px;height:18px}
.chip.muted{background:var(--thin);color:var(--faint);opacity:.65}
.chip.good{background:var(--chip-bg);color:var(--chip-fg)}
.chip.bad{background:var(--bad-bg);color:var(--bad)}

.hero{display:flex;align-items:center;gap:13px;padding:15px 16px}
.hero .chip{width:44px;height:44px;border-radius:10.5px}
.hero .chip svg{width:30px;height:30px}
.eyebrow{font-size:12px;font-weight:500;color:var(--muted)}
.big{margin-top:1px;font-size:18.5px;font-weight:600;letter-spacing:-.015em;line-height:1.25;overflow-wrap:anywhere}
.banner{display:flex;align-items:flex-start;gap:9px;padding:10px 16px;font-size:13.5px}
.banner.bad{background:var(--bad-bg);color:var(--bad)}
.banner .ic{margin-top:1px}

.stats{display:grid;grid-template-columns:1fr 1fr}
.tile{padding:12px 16px;border-bottom:.5px solid var(--line)}
.tile:nth-child(odd){border-right:.5px solid var(--line)}
.tile:nth-last-child(-n+2){border-bottom:0}
.tile .k{font-size:12px;color:var(--muted)}
.tile .v{margin-top:3px;font-size:19.5px;font-weight:600;letter-spacing:-.015em;line-height:1.22;overflow-wrap:anywhere}
.tile .s{margin-top:3px;font-size:11.5px;line-height:1.4;color:var(--muted)}
.meter{display:block;margin-top:7px}
.meter .track{fill:var(--line-strong)}
.meter .fill.good{fill:var(--good-fill)}
.meter .fill.warn{fill:var(--warn-fill)}
.meter .fill.bad{fill:var(--bad-fill)}

.row.log{align-items:flex-start;padding:10px 16px}
.row.log .chip{margin-top:1px}
.l1{font-size:14px;font-weight:500}
.l2{margin-top:1px;font-size:12px;color:var(--muted);overflow-wrap:anywhere}
.err{margin-top:3px;font-size:12px;color:var(--bad);overflow-wrap:anywhere}
.empty{padding:24px 16px;font-size:13.5px;text-align:center;color:var(--muted)}
.empty .t{margin-bottom:3px;font-size:14px;font-weight:500;color:var(--text)}

.intro{padding:2px 4px 0;font-size:12.5px;line-height:1.55;color:var(--muted)}
.intro p{display:inline}
.intro p+p::before{content:" "}
.explain{display:grid;gap:4px;padding:10px 16px 13px}
.explain .summary{font-size:13.5px;color:var(--text)}
.explain .state{font-size:12.5px;line-height:1.48;color:var(--muted)}
.explain .state:not(.active){display:none}
.switch{position:relative;flex:none;width:50px;height:30px;padding:0;border:0;border-radius:999px;background:var(--switch-off);transition:background-color .18s}
.switch::after{content:"";position:absolute;inset:-6px -4px}
.switch[aria-checked=true]{background:#34c759}
@media (prefers-color-scheme:dark){.switch[aria-checked=true]{background:#30d158}}
.knob{position:absolute;top:2px;left:2px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.22);transition:transform .2s cubic-bezier(.22,1,.36,1)}
.switch[aria-checked=true] .knob{transform:translateX(20px)}

.segmented{display:flex;flex:1;padding:2px;border-radius:8.5px;background:var(--thin)}
.segmented button{flex:1;height:29px;border:0;border-radius:7px;background:none;color:var(--muted);font-size:13px;font-weight:500;transition:background-color .15s,color .15s}
.segmented button[aria-pressed=true]{background:var(--pick);box-shadow:0 .5px 2px rgba(0,0,0,.1);color:var(--text);font-weight:600}

.result .meta{margin-bottom:5px;font-size:12px;font-weight:500}
.result.good .meta{color:var(--good)}
.result.bad .meta{color:var(--bad)}
.result .reply{font-size:14px;line-height:1.52;white-space:pre-wrap;overflow-wrap:anywhere;-webkit-user-select:text;user-select:text}
.result.bad .reply{color:var(--bad)}
.result img{display:block;max-width:100%;height:auto;margin-top:10px;border-radius:10px}
.spin{flex:none;width:15px;height:15px;border:1.8px solid var(--line-strong);border-top-color:var(--link);border-radius:50%;animation:spin .75s linear infinite}
.btn.primary .spin{border-color:rgba(255,255,255,.35);border-top-color:#fff}
@keyframes spin{to{transform:rotate(360deg)}}

.savebar{position:fixed;bottom:calc(var(--tab-h) + env(safe-area-inset-bottom) + 10px);left:50%;z-index:8;display:flex;align-items:center;gap:8px;width:calc(100% - 28px);max-width:480px;padding:8px 8px 8px 16px;border-radius:12px;opacity:0;pointer-events:none;transform:translate(-50%,130%);transition:transform .24s cubic-bezier(.22,1,.36,1),opacity .16s}
.savebar.show{opacity:1;pointer-events:auto;transform:translate(-50%,0)}
.savebar .count{flex:1;font-size:13.5px;font-weight:500}
.toast{position:fixed;top:calc(env(safe-area-inset-top) + 12px);left:50%;z-index:30;width:max-content;max-width:calc(100% - 32px);padding:8px 14px;border-radius:10px;background:var(--toast);-webkit-backdrop-filter:blur(22px) saturate(150%);backdrop-filter:blur(22px) saturate(150%);box-shadow:var(--float);color:#fff;font-size:13.5px;font-weight:500;text-align:center;white-space:pre-line;opacity:0;pointer-events:none;transform:translate(-50%,-8px);transition:opacity .16s,transform .2s cubic-bezier(.22,1,.36,1)}
.toast.show{opacity:1;transform:translate(-50%,0)}
.toast.bad{background:rgba(180,35,24,.93)}

.mask{position:fixed;inset:0;z-index:20;display:flex;justify-content:center;background:var(--overlay);animation:dim .18s ease-out}
.mask.bottom{align-items:flex-end}
.mask.center{align-items:center;padding:24px}
.dialog{width:100%;max-width:320px;padding:20px;border-radius:16px;animation:pop .2s cubic-bezier(.22,1,.36,1)}
.dialog h3{font-size:16px;font-weight:600}
.dialog p{margin-top:6px;font-size:13.5px;line-height:1.48;color:var(--muted);white-space:pre-line}
.dialog .actions{display:flex;gap:8px;margin-top:18px}
.dialog .actions .btn{flex:1;height:40px}
.sheet{display:flex;flex-direction:column;width:100%;max-width:540px;max-height:86%;border-radius:18px 18px 0 0;animation:rise .24s cubic-bezier(.22,1,.36,1)}
.sheet-head{position:relative;display:flex;align-items:center;justify-content:space-between;padding:20px 18px 10px}
.sheet-head::before{content:"";position:absolute;top:7px;left:50%;width:36px;height:4px;margin-left:-18px;border-radius:2px;background:var(--faint);opacity:.38}
.sheet-head strong{font-size:16px;font-weight:600}
.sheet-body{padding:0 16px calc(18px + env(safe-area-inset-bottom));overflow:auto;-webkit-overflow-scrolling:touch}
.sheet-note{padding:8px 0;font-size:13.5px;white-space:pre-line}
.sheet-note.bad{color:var(--bad)}
@keyframes dim{from{background-color:transparent}}
@keyframes rise{from{opacity:0;transform:translateY(24px)}}
@keyframes pop{from{opacity:0;transform:scale(.97)}}

.notice{display:block;width:calc(100% - 32px);max-width:390px;margin:calc(env(safe-area-inset-top) + 14vh) auto 24px;padding:32px 24px 26px;border-radius:18px;text-align:center}
.notice .logo,.notice picture.logo,.notice img.logo{width:56px;height:56px;margin:0 auto 16px;border-radius:13px}
.notice .logo svg{width:26px;height:26px}
.notice h1{font-size:19px;font-weight:600;letter-spacing:-.01em}
.notice p{margin-top:8px;font-size:14px;color:var(--muted);white-space:pre-line}
.notice .btn{margin-top:20px}
.notice .foot{padding:0;background:none;margin-top:16px;font-size:12.5px}

@media (min-width:600px){
.mask.bottom{align-items:center;padding:24px}
.sheet{border-radius:16px;animation-name:pop}
.sheet-head{padding-top:16px}
.sheet-head::before{display:none}
.row.actions .btn{flex:0 1 auto;min-width:136px}
.stats{grid-template-columns:repeat(4,1fr)}
.tile,.tile:nth-child(odd),.tile:nth-last-child(-n+2){border-top:0;border-right:.5px solid var(--line);border-bottom:0}
.tile:last-child{border-right:0}
}
@media (min-width:900px){
.shell{display:flex}
.tabs{position:sticky;top:14px;right:auto;bottom:auto;left:auto;flex:none;flex-direction:column;justify-content:flex-start;align-self:flex-start;gap:2px;width:var(--side-w);height:calc(100vh - 28px);margin:14px 0 14px max(14px,env(safe-area-inset-left));padding:16px 10px;border-top:0;border-radius:15px;background:linear-gradient(180deg,var(--sheen),transparent 50%),var(--glass-nav);box-shadow:var(--shadow)}
.tabs::before{display:block}
.side-brand{display:flex;align-items:center;gap:10px;padding:2px 10px 16px;font-size:15px;font-weight:600}
.tab{flex:none;max-width:none;flex-direction:row;gap:10px;padding:8px 12px;border-radius:9px;color:var(--muted);font-size:13.5px}
.tab .ico{width:auto;height:auto}
.tab .ico svg{width:18px;height:18px}
.tab[aria-current=page]{background:var(--pick);box-shadow:0 .5px 2px rgba(0,0,0,.06);color:var(--text)}
.main{flex:1;padding-bottom:48px}
.appbar,html.scrolled .appbar{position:static;max-width:840px;margin:0 auto;padding:30px 32px 8px;background:none;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none}
.brand{display:none}
.page-title{position:static;flex:1;width:auto;height:auto;margin:0;overflow:visible;clip:auto;font-size:20px;font-weight:600;letter-spacing:-.015em}
.page{max-width:840px;padding:10px 32px 0}
.savebar{bottom:22px;left:calc(50% + (var(--side-w) + 14px) / 2)}
}
@media (hover:hover) and (pointer:fine){
input,textarea,.row input[type=text],.search{font-size:14px}
.btn:hover{filter:brightness(.98)}
.btn.primary:hover{filter:brightness(1.05)}
.tab:not([aria-current=page]):hover{background:var(--thin)}
.link:hover{text-decoration:underline}
.card-head.click:hover{background:var(--thin)}
.row.pick:hover,.row.tpl:hover,.row.disclosure:hover{background:var(--thin)}
}
html.theme-minimal{--bg:#f2f2f7;--appbar-bg:rgba(242,242,247,.9);--tabbar-bg:rgba(249,249,251,.94);--mesh:none;--text:#1c1c1e;--muted:#545458;--faint:#76767b;--accent:#0066cc;--accent-top:#1a62bd;--accent-bot:#1a62bd;--on-accent:#fff;--link:#005bb8;--soft:rgba(0,102,204,.1);--ring:rgba(0,102,204,.22);--good:#065f38;--good-bg:rgba(22,163,74,.11);--good-fill:#248a3d;--bad:#b42318;--bad-bg:rgba(220,38,38,.1);--bad-fill:#d70015;--warn:#7c4000;--warn-bg:rgba(217,119,6,.13);--warn-fill:#c93400;--glass:#ffffff;--glass-nav:rgba(249,249,251,.94);--glass-strong:#ffffff;--thin:rgba(118,118,128,.08);--field:#f2f2f7;--pick:#ffffff;--chip-bg:rgba(118,118,128,.08);--chip-fg:#2c2c2e;--hi:rgba(255,255,255,0);--sheen:rgba(255,255,255,0);--line:rgba(60,60,67,.12);--line-strong:rgba(60,60,67,.2);--switch-off:rgba(120,120,128,.2);--shadow:none;--float:0 6px 20px rgba(0,0,0,.08),0 1px 2px rgba(0,0,0,.04);--overlay:rgba(0,0,0,.32);--toast:rgba(28,28,30,.92)}
@media (prefers-color-scheme:dark){html.theme-minimal{--bg:#000000;--appbar-bg:rgba(0,0,0,.88);--tabbar-bg:rgba(22,22,24,.94);--text:#f2f2f7;--muted:#98989f;--faint:#84848c;--accent:#0a84ff;--accent-top:#1f63c6;--accent-bot:#1f63c6;--on-accent:#fff;--link:#47a1ff;--soft:rgba(10,132,255,.16);--ring:rgba(10,132,255,.32);--good:#5de38c;--good-bg:rgba(48,209,88,.15);--good-fill:#30d158;--bad:#ff8a80;--bad-bg:rgba(255,69,58,.17);--bad-fill:#ff453a;--warn:#ffd466;--warn-bg:rgba(255,159,10,.17);--warn-fill:#ff9f0a;--glass:#1c1c1e;--glass-nav:rgba(22,22,24,.94);--glass-strong:#1c1c1e;--thin:rgba(118,118,128,.2);--field:#2c2c2e;--pick:#3a3a3c;--chip-bg:rgba(118,118,128,.2);--chip-fg:#d1d1d6;--hi:rgba(255,255,255,0);--sheen:rgba(255,255,255,0);--line:rgba(84,84,88,.45);--line-strong:rgba(84,84,88,.65);--switch-off:rgba(120,120,128,.36);--shadow:none;--float:0 8px 24px rgba(0,0,0,.55);--overlay:rgba(0,0,0,.55);--toast:rgba(44,44,46,.95)}}
:where(html.theme-minimal) body::before,:where(html.theme-minimal) body::after,:where(html.theme-minimal) .page::before,:where(html.theme-minimal) .card::before,:where(html.theme-minimal) .tabs::before,:where(html.theme-minimal) .savebar::before,:where(html.theme-minimal) .sheet::before,:where(html.theme-minimal) .dialog::before,:where(html.theme-minimal) .notice::before{display:none}
:where(html.theme-minimal) .card,:where(html.theme-minimal) .notice,:where(html.theme-minimal) .sheet,:where(html.theme-minimal) .dialog{-webkit-backdrop-filter:none;backdrop-filter:none}
:where(html.theme-minimal) .card{border:.5px solid var(--line);border-radius:12px;background:var(--glass)}
:where(html.theme-minimal) .notice{border:.5px solid var(--line);border-radius:16px;background:var(--glass)}
:where(html.theme-minimal) .tabs{border:0;border-top:.5px solid var(--line-strong);border-radius:0;background:var(--tabbar-bg);box-shadow:none}
:where(html.theme-minimal) .savebar{border:.5px solid var(--line);border-radius:12px;background:var(--glass-nav)}
:where(html.theme-minimal) .sheet{border-top:.5px solid var(--line);border-radius:16px 16px 0 0;background:var(--glass-strong)}
:where(html.theme-minimal) .dialog{border:.5px solid var(--line);border-radius:14px;background:var(--glass-strong)}
:where(html.theme-minimal) .search,:where(html.theme-minimal) textarea{border-color:transparent;border-radius:9px}
:where(html.theme-minimal) .btn{border-color:transparent;border-radius:9px;background:var(--thin)}
:where(html.theme-minimal) .btn.primary{border-color:transparent;background:var(--accent-top)}
:where(html.theme-minimal) .btn.small{border-radius:7.5px}
@media (min-width:600px){:where(html.theme-minimal) .sheet{border:.5px solid var(--line);border-radius:16px}}
@media (min-width:900px){:where(html.theme-minimal) .tabs{border:.5px solid var(--line);border-radius:14px;background:var(--glass-nav)}:where(html.theme-minimal) .tabs::before{display:none}:where(html.theme-minimal) .tab[aria-current=page]{background:var(--soft);box-shadow:none;color:var(--link)}}
@media (prefers-contrast:more){html.theme-minimal{--line:rgba(60,60,67,.38);--line-strong:rgba(60,60,67,.58)}}
@media (prefers-contrast:more) and (prefers-color-scheme:dark){html.theme-minimal{--line:rgba(255,255,255,.45);--line-strong:rgba(255,255,255,.68)}}
@supports not ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px))){:root{--a-card:.92;--a-nav:.94;--a-strong:.97}}
@media (prefers-contrast:more){:root{--a-card:.92;--a-nav:.94;--a-strong:.97;--line:rgba(15,23,42,.38);--line-strong:rgba(15,23,42,.55)}}
@media (prefers-contrast:more) and (prefers-color-scheme:dark){:root{--line:rgba(255,255,255,.4);--line-strong:rgba(255,255,255,.6)}}
@media (prefers-reduced-transparency:reduce){:root{--a-card:1;--a-nav:1;--a-strong:1;--tabbar-bg:var(--bg)}.card,.tabs,html.scrolled .appbar,.savebar,.sheet,.dialog,.notice,.toast{-webkit-backdrop-filter:none;backdrop-filter:none}}
@media (forced-colors:active){.card,.tabs,.savebar,.sheet,.dialog,.notice,.btn,.pill,.badge{border:1px solid CanvasText;-webkit-backdrop-filter:none;backdrop-filter:none}.card::before,.tabs::before,.savebar::before,.sheet::before,.dialog::before,.notice::before{display:none}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;
