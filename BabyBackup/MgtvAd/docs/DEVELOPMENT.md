# 开发说明

## 思路

**不拦截广告接口，而是把响应改成服务器自己「没有广告」时返回的样子。** 直接拦截（`reject`）会让客户端等超时、重试，或者退回本地缓存的广告。

每一种「空」形态都能在抓包（2026-11-29，App 9.4.8，iOS 27.3，会话 `2026-11-29-182802`）里找到服务器自己返回的样本：

| 形态 | 抓包里的依据 |
|---|---|
| VAST 无广告：只剩 `<Extensions>` | `m/page`、`m/bdpage`、`app/player`、`app/barrage`、`app/progress`、`app/el`、`channel/rprain` 都出现过 197–333 字节的空 VAST |
| 会员入口 `data: {}` / `[]` | `vip.bz …/dynamic_entry` 27 个样本里有 6 个是 85 字节的 `{"status":"200","msg":"","data":{}}`（含 JSONP 形式） |
| 下拉二楼关闭 | `floor/detail` 的 279 字节样本：`masterSwitch: 2`、`guideSwitch: 2`、`moduleDatas: null` |

## 接口与改写

| 开关 | 接口（`mobile.da.mgtv.com` 除外另注） | 改写 |
|---|---|---|
| BOOT | `POST /json/app/bdboot` | `data` 置为 `{}`，其余字段保留 |
| BOOT | `POST /creative/list` | 数组清空 |
| PAGE | `POST /m/page`、`/m/bdpage`、`/app/el`、`/channel/rprain` | 删除所有 `<Ad>` |
| PLAYER | `POST /app/player`、`/app/barrage`、`/app/progress` | 删除所有 `<Ad>` |
| CONFIG | `mobile.api.mgtv.com/mobile/getConfig`、`/mobile/config` | `adModule.useADSdk=0`；`dc_adConfig`、`relative_ads`、`progress_bar_ad_switch`、`playview_box_ad_switch` 置 `"0"` |
| CHANNEL | `dc.bz.mgtv.com/dynamic/v1/channel/ads` | 删除 `data.ad`（保留 `data.politics`） |
| CHANNEL | `pianku.api.mgtv.com/rider/list/mobile/v4` | `data.advs` 清空 |
| LAYER | `layer.bz.mgtv.com/layer/conf`、`/layer/confv2` | `data.layer`、`data.layer_list` 清空（保留 `sys_layer`） |
| FLOOR | `floor.bz.mgtv.com/floor/detail`、`damang.api.mgtv.com/drop/down/second/floor` | 见上表 / `switchFlag`、`adSwitchFlag` 置 0 |
| VIPENTRY | `vip.bz.mgtv.com/client/dynamic_entry` | `data` 置空 |
| PENDANT | `hb-boom.api.mgtv.com/release/pullReleaseInfo` | 首页左下角「芒果卡」挂件：`data.featureHomePageReleases` 非空时置 `[]`。首页那条请求带 `releaseEntranceType=100`，抓包里它的响应总是带数组；`null` 只出现在其他入口的请求里（`107`、点播页），所以不用 `null`。真机待确认 |
| MEBANNER | `me.bz.mgtv.com/v4/module/list` | 删除 `moduleType: 6`（banner 列表区）；删掉「芒好玩游戏记录」卡片（`moduleType: 31`）里的 `gamePlayList`（服务器在没有游戏时也不带这个字段） |
| ENTRY | `me.bz.mgtv.com/v4/module/list` | 在辅助功能区（`moduleType: 1500`）末尾复制最后一项，改成「去广告设置」，`jumpUrl` 指向设置页 |
| AIPLAY | `hb-airender.api.mgtv.com/api/v1/ai-app/vod/apps` | `data.hotWorks` 清空 |
| AIPLAY | `hb-airender.api.mgtv.com/api/v1/ai-app/vod/participants` | `fixedEntrySwitch`、`recommendCardEntrySwitch`、`verticalEntrySwitch` 置 0，`participants` 清空 |
| SHOPTAB | `mobile.api.mgtv.com/mobile/config` | `XmsellSwitch`（小芒电商开关）置 `"0"`，保持原类型；真机确认能隐藏底部「周边」标签 |
| SHOPMOD | `mobile-thor.api.mgtv.com/v1/vod/info` | 删除 `data.template.modules` 里 `dataType: 601` 的模块（「周边大放送」） |
| SHOPMOD | `recom.api.mgtv.com/xyt/banner` | `data` 置 `null`（抓包里服务器自己的空形态） |
| AGENT | `mobile.api.mgtv.com/mobile/config` | `mg_agent_switch`（JSON 字符串）里的 `enable`、`state`、`mobile`、`proactive`、`bubbleInPlayer`、`bubbleNotInPlayer` 置 0 |
| TICKET | `mobile-stream.api.mgtv.com/v1/video/source`（请求阶段） | Query 里的 `ticket` 换成设置里填写的值（32 位十六进制，保留大小写）；留空或格式不对则不替换 |

VAST 里 `<Ad>` 的删除用深度计数，能处理嵌套和自闭合，CDATA 里的文本不参与匹配，不碰 `<Ads>`、`<AdSystem>` 这类名字以 `Ad` 开头的元素。已经没有广告的响应不会被重写。

## 域名屏蔽

全部来自广告响应里引用的地址（抓包里能对上的才收）：

- `ys.da.mgtv.com`、`py.da.mgtv.com`、`d.da.mgtv.com`：曝光 / 点击 / 错误监测（本次抓到 45 + 3 + 2 次请求）
- `img.da.mgtv.com`、`video.da.mgtv.com`：广告图片 / H5 素材包、广告视频（`video.da` 本次抓到 7 次 mp4 请求）
- `x.da.hunantv.com`、`y.da.hunantv.com`：秒针 MMA SDK 配置
- `hunantv-mipdx.cn.miaozhen.com`、`hunantv.m.cn.miaozhen.com`：秒针曝光监测
- `nexoras.datads.cn`、`nexorax.datads.cn`、`dsp-tos.mongac.com`、`v2.reachmax.cn`、`pmg.in-neo.cn`、`p66-ad.adkwai.com`、`p3-lm.adkwai.com`：第三方广告平台的素材 / 上报 / 落地页

**没有**屏蔽 `mobile.da.mgtv.com`：同一个域名下还有 `sdk/config`、`init/check` 等 SDK 初始化接口，整域拦掉客户端表现未知；`da.log.mgtv.com`、`vipdata.log.mgtv.com` 是普通统计，也不动。

## 内置设置页

入口在「我的」页辅助功能区，用 `imgotv://webview?url=` 打开 `https://mobile.api.mgtv.com/mgtv-ad-settings`。这个地址没有真实服务，由请求阶段的脚本直接返回页面（QX 用 `script-echo-response`，Stash 用 `type: request`）；开关通过同一地址下的 `/set`、`/reset` 保存，请求必须带 `x-mgtv` 头，防跨站触发。值写进 `mgtv_<键>`，与 BoxJS 共用。设置页规则带上全部模块参数，页面初始状态才和模块里的设置一致。

**同一个 URL 只放一条响应规则**：`mobile/config`（CONFIG + AGENT）和 `me.bz` 的模块列表（MEBANNER + ENTRY）各用一条规则、一个脚本调用处理多个开关，避免 QX / Stash 对重叠规则只执行第一条。

## 目录与构建

照网易云去广告的工程结构：基于 [@nsnanocat/util](https://github.com/NSNanoCat/util) 做跨平台适配，源码在 `src/`，rollup 打包到 `dist/`，再复制一份到根目录的 `mgtvad.js`（订阅用的就是根目录这份，`dist/` 不提交）。

```
src/
  response.js              入口：响应阶段走 Response，请求阶段分发设置页与 ticket 替换
  database.mjs             默认设置（开关）
  function/
    setENV.mjs             设置合并：默认值 → $argument → BoxJS / 设置页
    json.mjs               JSON / JSONP 解析、patch
    vast.mjs               删除 VAST 里的 <Ad>
    entry.mjs              设置页地址、入口 id
  process/
    Response.mjs           路由分发（同一 URL 命中多条时一起处理）
    settingsPage.mjs       App 内设置页：读写与路由
    settingsView.mjs       设置页分组与页面渲染
    handlers/
      index.mjs            路由表（URL → 开关 → 处理器）
      ad.mjs               开屏 / VAST / 广告开关 / 频道片库广告位
      popup.mjs            运营弹窗 / 下拉二楼 / 会员推广入口 / 芒果卡挂件
      me.mjs               我的页横幅 / 设置入口
      ai.mjs               AI 玩空间 / 热门作品 / 悬浮助手
      shop.mjs             底部「周边」标签 / 播放页周边大放送
      video.mjs            播放接口 ticket 替换（请求阶段）
```

```powershell
npm install
npm run build          # rollup 打包 → dist/mgtvad.js → 复制到 mgtvad.js
npm run build:dev      # 不压缩，输出 dist/mgtvad.dev.js
npm run build:watch    # 监听源码自动构建
```

处理器签名：`(o) => boolean`，原地改 JSON 对象，返回有没有改动；文本类（VAST）是 `(body) => string | null`。新增一个广告位只要：写处理器、在 `handlers/index.mjs` 加一行路由、在 `database.mjs` 加开关，再同步四端配置和 BoxJS。

## 设置优先级

默认值 → `$argument` → BoxJS / 设置页（键名 `mgtv_*`，最高）。Quantumult X 一般不向脚本传 `$argument`，靠 BoxJS 修改。

## 自测

```powershell
npm test
```

先构建，再跑三组：

- `test/selftest.js [抓包目录]`：直接测 `src` 里的模块。单元用例（VAST 嵌套 / 自闭合 / CDATA / 未闭合、JSONP 外壳、各处理器、设置合并、设置页读写）加回放（把抓包里命中规则的真实响应逐条过一遍，核对 VAST 外壳和标签平衡、JSON 只改允许变化的路径）
- `test/dist.js [抓包目录]`：测**打包产物** `dist/mgtvad.js`。在沙箱里模拟 Surge / Stash / Loon / Quantumult X 的全局变量（`test/harness.js`），覆盖响应阶段、请求阶段的设置页、各平台的存储接口、QX 的状态行转换，并把抓包里的真实响应在产物和源码上各跑一遍，结果必须一致；还会检查根目录的 `mgtvad.js` 是不是最新构建
- `test/configs.js`：四端配置一致性。每个平台的脚本规则都覆盖路由里的所有 URL（含抓包里的真实 URL）且每个 URL 只被一条规则命中、不误命中无关接口，REJECT 域名 / MitM 主机四端一致，BoxJS 与默认设置一致，所有配置指向同一个脚本地址

抓包目录默认是 `../api-captures/2026-11-29-182802`。里面是未脱敏数据，只放本机，不要提交。目录不存在时跳过回放。

## 本地测试

```powershell
npm run serve
```

默认端口 8787，提供根目录构建好的 `mgtvad.js` 和四端配置、BoxJS 共六个文件，并把里面的 GitHub 链接换成请求用的地址；`/mgtv-ad-settings` 是设置页预览（存储在内存里，重启清空，不影响真机）。手机和电脑在同一网络，订阅 `http://电脑地址:8787/mgtv.sgmodule`（Loon、QX、Stash、BoxJS 同理）。改完源码先 `npm run build`，再在代理软件里刷新模块 / 脚本。

## 没有验证的地方（需要真机）

1. **开屏**：抓包里 `bdboot` 的三个响应全都带广告，没有服务器自己的「无广告」样本，`data: {}` 是推测。如果客户端对空 `data` 处理不好（例如仍然展示一个空白开屏、或者重试），改成别的形态要重新抓包。
2. **`useADSdk` 等开关的语义**来自字段名，抓包里没有对应的行为对照。
3. **`layer` 清空**：弹窗配置里 `sys_layer` 有空样本，`layer` / `layer_list` 没有，空数组是推测。
4. **gzip**：这些响应都带 `Content-Encoding: gzip`，脚本假定宿主在 `requires-body` 时已经解压。
5. **AI 相关开关**：`fixedEntrySwitch` 等与截图里的入口的对应关系、`mg_agent_switch.enable` 是否真能关掉悬浮机器人，都是从字段名和截图推的，抓包里没有行为对照。
6. **底部标签**：「周边」已真机确认（`XmsellSwitch`）。「短剧」（`damang_duanju_tab`）和「会员」（`checkUpdate` 的 `reviewState`）试过，App 确实收到了改后的值（捕获里能看到），但标签没变，已经删掉这两个开关。中间的「会员」：`dc.bz.mgtv.com/dynamic/v1/skin/config` 只下发它的图标（`menubar_iCON03_*`，上报里的来源是 `vip_tabbar_icon`），`mobile/config` 的 124 个键里没有任何一项控制这个标签；标签的名称和顺序是客户端写死的，没法自定义。
7. **设置入口**：复制的是辅助功能区最后一项（图标沿用它），`imgotv://webview` 打开自定义页面的表现、导航栏标题需要真机确认。
8. **缓存的开屏**：客户端本地可能已经缓存了下一次要展示的广告素材，第一次启动可能仍会出现。
9. **「芒果卡」挂件**：挂件的素材不在任何一次启动的响应里，是客户端缓存的上一次 `releaseEntranceType=100` 的结果（点击上报里的 `releaseId=129` 对得上）。装模块后的那次冷启动只发了 `107` 的请求，没发 `100`，规则没机会执行。置 `[]` 能不能清掉缓存要等下一次 `100` 的请求再抓包确认。
10. **游戏记录卡片**：删掉 `gamePlayList` 后卡片本身是否隐藏、版面是否正常，没有真机对照。

## 没覆盖的广告位

这次抓包没操作到的页面，可能还有别的广告接口：搜索结果页、直播、短视频流、评论区、站内信、会员中心活动页、各频道的二级页。发现漏网的广告位，重新抓包后：

1. 用 `surge-api-capture` 抓到该页面的请求，找到返回广告内容的接口；
2. 在 `src/process/handlers/` 加处理器和路由，保持「改成服务器自己的空形态」的原则；
3. 同步四端配置、BoxJS 和这里的接口表，`npm test` 通过再发布。
