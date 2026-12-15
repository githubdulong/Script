# 开发说明

## 命令和目录

```bash
npm test                         # 全部测试（不会访问外网）
npm run build                    # 打包脚本并生成四个工具的配置
npm run dev                      # 在电脑上预览设置面板
```

`npm run dev` 之后打开 <http://localhost:5191/>（需要 Node 22.2 以上）。它把浏览器的请求交给真正的 `src/web.mjs`，模型、画图、模型列表、余额由一个本地的假服务代答，所以「测试」「选择」「画一张试试」都有结果；数据只存在内存里。看手机上的效果，把浏览器窗口调成手机宽度即可。改了 `src/web-style.mjs` 里的样式或 `src/web-glass.mjs` 里的玻璃折射，刷新页面就能看到，不用重启（改 `src/web-client.mjs` 要重启）。

对照真实抓包样本（前三个指向抓到的 SSE 响应文件，视觉智能的是整段 HAR；没设置时对应的测试会跳过）：

```bash
SIRI_SAMPLE=/路径/文字回答样本 SIRI_IMAGE_SAMPLE=/路径/画图回答样本 SIRI_COMPOSE_SAMPLE=/路径/创作回答样本 SIRI_VISION_HAR=/路径/视觉智能的抓包.har npm test
```

在电脑上用打包好的脚本真实调用一次，不用等手机上的 Siri（会依次演示对话、账号名、面板，生成了图片的话还会把图取回来存到临时目录）：

```bash
E2E_PROVIDER=deepseek E2E_KEY=你的密钥 node e2e.mjs
E2E_PROVIDER=deepseek E2E_KEY=对话密钥 E2E_IMAGE_PROVIDER=openai E2E_IMAGE_KEY=画图密钥 node e2e.mjs "画一只小企鹅"
```

目录：

```
src/main.mjs         对话脚本：解析 Siri 请求 → 问模型 → （画图）→ 生成 Siri 响应
src/account.mjs      账号信息脚本：生成账号名
src/serve-image.mjs  本地图片脚本：返回存好的图片
src/panel.mjs        Surge 面板脚本
src/notify.mjs       发通知（$notification，Quantumult X 用 $notify；发不出去也不影响脚本）
src/web.mjs          设置面板脚本：路由、入口跳转、令牌和跨站检查
src/web-api.mjs      设置面板的后端接口（状态、保存、测试、模型列表、画图测试、余额……）
src/web-auth.mjs     设置面板的访问令牌
src/web-page.mjs     设置面板的页面外壳、响应头（内容安全策略）、提示页
src/web-client.mjs   设置面板的网页端程序（在手机浏览器里运行；页面直接用它的源码）
src/web-glass.mjs    设置面板的玻璃折射和动态背景（在手机浏览器里运行；页面直接用它的源码）
src/web-style.mjs    设置面板的样式（玻璃质感，手机悬浮标签栏 / 宽屏悬浮侧栏）
src/settings.mjs     面板里保存的设置，和模块参数合并
src/settings-rules.mjs  面板提交的值的校验规则（每个模块参数一条）
src/models.mjs       向服务商要模型列表
src/test-model.mjs   测试模型（Surge 面板和设置面板共用）
src/now.mjs          「当前时间」说明
src/compose.mjs      创作（写作工具里的「撰写」）：内置提示词、输出格式、把回答拆成正文和三条建议
src/vision.mjs       视觉智能（相机识图）：内置提示词、不能识图时的说明、标题
src/features.mjs     接管项：按 User-Agent 认出是哪个功能发的请求、各自的开关和说明
src/headers.mjs      读请求头（名字不分大小写）
src/config.mjs       参数解析与校验
src/providers.mjs    服务商表（想再兼容一家，在这里加一行；`textOnly` 标出不能识图的型号，`body` 是对话请求里固定带的参数；`oauth` 标出支持订阅登录的服务商）
src/oauth.mjs        订阅登录：ChatGPT / Claude 的 OAuth 预设、PKCE、授权地址、换令牌、refresh token 续期、导入命令行工具的登录文件；令牌存在 SiriLLMOAuth
src/custom.mjs       自定义服务商：设置项的名字、接口格式和模板、请求头 / 请求体参数的校验、整理成配置
src/urls.mjs         服务商地址的整理（自动补 /v1、Azure 的资源地址和 api-version、认 Google 的地址）
src/llm.mjs          构造请求（含 ChatGPT 订阅的 Codex Responses 格式）、解析 OpenAI / Claude 两种格式的返回（含工具调用和 SSE 流式事件）、请求被对方断开时重发一次（fetchWithRetry）、订阅登录的 401 刷新重试
src/image.mjs        画图工具、画图接口（Google 地址走 Gemini 原生 :generateContent，其余是 /images/generations）、把图片存到本地；生成加下载共用一份时间额度
src/balance.mjs      余额查询（带缓存）
src/siri.mjs         Siri（千问协议）的请求解析与响应事件生成（文字、画图）
src/state.mjs        请求结果和请求记录、余额缓存、本地图片的持久化
src/session.mjs      追问的前文：回答后存下对话，追问时按会话号取回
src/bytes.mjs        base64（解码不复制长字符串，省手机内存）与图片格式 / 尺寸识别
src/budget.mjs       一次问话里共用的时间额度
src/log.mjs          不带 emoji 的日志；脚本结束时交出结果（Quantumult X、Stash 的格式不同）
src/platform.mjs     当前是哪个代理工具，及报错里对应的说法
src/forward.mjs      Quantumult X 的「原样放行」：脚本重发原请求
src/constants.mjs    要拦截的主机名与 pattern
src/arguments.mjs    模块参数表（各工具的配置文件由它生成）
src/module.mjs       生成四个配置：.sgmodule（Surge）、.lpx（Loon）、.quanx.conf（Quantumult X）、.stoverride（Stash）
src/deps.mjs         统一从 util 取用工具；补上 Loon / Stash 删存储、Quantumult X 取二进制
dev/panel-server.mjs 在电脑上预览设置面板（npm run dev）
test/fake-dom.mjs、test/panel-harness.mjs  在 Node 里运行设置面板网页端程序的假浏览器和测试台
test/glass-env.mjs   玻璃折射脚本的假浏览器（假 WebGL、画布、帧回调、DOM 变动通知）和假的 siriGlass
test/oauth.test.mjs  订阅登录：PKCE、授权地址、换令牌、刷新、导入、配置解析、Codex / Claude 订阅请求与 SSE 解析
test/oauth-flow.test.mjs  订阅登录的面板接口、设置面板流程和 Siri 请求端到端（本地假上游）
test/platform-env.mjs  Loon / Quantumult X / Stash 的假运行环境（Surge 的是 surge-env.mjs）
test/platforms.test.mjs  四个配置文件的写法和互相一致；platform-runtime.test.mjs 在三个假环境里跑打包后的脚本
test/stash-arguments.test.mjs  按官方文档核对 Stash 覆写参数的声明和代入；yaml-subset.mjs 是配套的严格 YAML 解析器
```

- 为什么不用 util 的包入口：它在加载时会解析整个 `$argument`，日志开到 `DEBUG` 会把密钥打出来，它的 `qs.parse` 还会截断含 `=` 的值、遇到单独的 `%` 直接抛错。所以参数由 `src/config.mjs` 自己解析，只按需引入 util 的具体模块，见 `src/deps.mjs`。
- 测试跑的是最终打包出来的脚本：放进一个只有 Surge（或 Loon / Quantumult X / Stash）全局变量的沙盒里，没有 Node 的 `require` / `process`。打包结果必须是纯 ASCII，所以源码里正则里的中文要写成 Unicode 转义。
- 四个工具的差别只在三处：配置文件的写法（`src/module.mjs`）、脚本交出结果的方式（`src/log.mjs` 的 `complete`）、存储删除和二进制请求（`src/deps.mjs`）。本地回复统一写成 Surge 的 `{response:{…}}`，放行统一写成 `{}`，由 `complete` 转成各工具认的格式。
- 模块参数、`argument=`、代码三处都由 `src/arguments.mjs` 保持一致，测试会检查。设置面板能保存的项也必须和模块参数一一对应（`src/settings-rules.mjs`），少一项、多一项都会让测试失败。
- Stash 的覆写参数（`arguments`）同样由参数表生成：只有 `1` / `0` 的做成 `switch`，有固定选项的做成 `select`，其余是 `input`。Stash 脚本的 `argument` 是字符串，所以每个脚本和磁贴写成 `{"名称":${args.名称|json},…}`，Stash 代入后脚本拿到一段 JSON 文本，`parseArgument` 解开它（开关的 `true` / `false` 变成 `1` / `0`）。万一 Stash 没有代入（模板原样留在 `$argument` 里），`parseArgument` 解析出来是空，设置面板里存的设置照常生效。
- 设置面板的网页端程序（`src/web-client.mjs`）是一个自给自足的函数，页面把它的源码原样放进 `<script>`。测试在隔离的沙盒里用假浏览器运行它（也运行打包压缩后的版本），所以它引用了模块里的任何变量都会当场失败；同时检查它不使用 `innerHTML` 之类会把文字当成网页代码的接口。
- 玻璃折射脚本（`src/web-glass.mjs`）同样是自给自足的函数，页面把它放在网页端程序前面运行。做法：背后一块固定的 WebGL 画布（`#glass-bg`）画动态背景；每块大玻璃（卡片、标签栏、保存栏、弹层、对话框）里放一块 2D 画布，共用一个 WebGL 着色器算好边缘折射、色散、磨砂和高光，再 `drawImage` 拷进去，只画屏幕上看得见的一截。背景是算出来的，不用贴图；不依赖 `backdrop-filter` 引用 SVG 滤镜（Safari 不支持）。着色器在显卡上跑，测试管不到：假 WebGL 只核对「着色器里声明的 uniform 都设了、设的都声明了」、每个滑杆对应的值、什么时候画、画哪一截、出问题怎么退回去。它的样子要在真浏览器里看：`npm run dev` 打开面板，调窗口尺寸、切浅色 / 深色，拖「外观」里的滑杆。背景色取自样式表里的 `--g-*` 变量（没有 WebGL 时的静态背景用的是同一组），改颜色改那里。
- 本地图片：Surge 单个存储值最大 4MB，所以按每块 3,000,000 个 base64 字符拆开存（`SiriLLMImage_<id>`、`SiriLLMImage_<id>_<序号>`，第一块带 `parts`）。单张最多 4 块（9 MB），所有图合计最多 6 块；只有一块的图和旧格式相同。
- 追问：Siri 接着问时发往 `/v1/sessions/<会话号>/responses`（抓包确认），请求里只有新的一句话和 `previous_choice_id`；这个地址不拦的话，请求会原样发给千问，千问返回 `session not exist or expired`，Siri 显示「无法从千问获得回答」。前文存在 `SiriLLMSessions`（`src/session.mjs`），整块读写，所以有条数、字数、段数和时间的上限；图片只留一句说明。追问的响应沿用地址里的会话号，开头不发 `session.created`：这一点是照首次回答推的，没抓到千问对追问的真实响应，只有 @Rabbit-Spec 在 iOS 和 Mac 上测试过这种写法。要对照，在设置里关掉「Siri 对话」接管，让千问真的答一次首问和一次追问，抓下来看。
- 断流重发：连接被复用时，如果对方已经把它关掉，会报 `EOF`、`Connection reset by peer` 之类的错，原样重发一次通常就通（`src/llm.mjs` 的 `fetchWithRetry`，对话、画图、下载都走它）。只认这类错误：超时、DNS、证书不重发；剩下的时间不到 10 秒也不重发。不加 `Connection: close`，HTTP/2 不允许这个头。
- 订阅登录：`OpenAIAuth` / `ClaudeAuth` 选 `oauth` 时，配置里是 `auth: "oauth"`，不需要 API 密钥；OpenAI 走 `codex` 格式（`chatgpt.com/backend-api/codex/responses`，Responses 的流式请求，SSE 里的 `response.output_text.delta` / `response.output_item.done` / `response.completed` 由 `parseSseReply` 解析），Claude 走 `anthropic` 格式并带 `anthropic-beta: oauth-2025-04-20`。令牌存在 `SiriLLMOAuth`（和设置分开，恢复为模块参数不会清掉），未完成的登录流程存在 `SiriLLMOAuthPending`（15 分钟过期）；`callModel` 在请求前取 access token（快过期先刷新），收到 401 时刷新一次再重试。OAuth 地址、客户端编号、回调地址和各家的接口地址在 `src/oauth.mjs` 的 `OAUTH` 里，服务商改流程时改那里。面板的 `oauth-start` / `oauth-exchange` / `oauth-import` / `oauth-logout` 接口和「模型」页的订阅登录区域对应；令牌不会发回面板，状态里只有登录标记、账号尾号和到期时间。订阅登录只用于对话，画图仍用对应服务商的 API 密钥。

## 自己托管脚本

模块里脚本的位置由构建时的环境变量 `SCRIPT_BASE` 决定。

- 设了网址前缀：script-path 是完整网址，装的时候各工具自动下载脚本。放到自己的 GitHub 仓库时这样构建，再用配置文件的 raw 链接安装：

  ```bash
  SCRIPT_BASE=https://raw.githubusercontent.com/你的用户名/仓库名/main/dist npm run build
  ```

- 没设：script-path 是相对路径。把 `Siri.LLM.sgmodule` 和 `dist` 里的五个 `.js` 文件放进 Surge 的配置目录（同一层）。只有 Surge 能这样用，另外三个工具的脚本必须是网址。

配置里的图标地址也从这个前缀换出来：末尾的 `/dist` 换成 `/docs/icon.png`（Surge、Loon、Stash 有图标字段，Quantumult X 没有）。前缀不以 `/dist` 结尾、或没设，就不写图标。

仓库里提交的四个配置文件是用 `SCRIPT_BASE=https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/siri-llm/dist` 构建的。改了代码重新构建、提交前要带上同样的 `SCRIPT_BASE`，否则配置会退回相对路径，从 raw 链接就装不了了。

## 没做的想法

- 绘图的额外请求参数：自定义服务商和中转现在不能给画图请求加参数。可以加一个设置框，或对 `gpt-image*` 自动带 `output_format: "jpeg"`，让大图直接变小。
- 超过上限时转成 JPEG：用 WebView 里的画布重新编码。画布在 Surge 的 WebView 里能不能用，还没验证。
