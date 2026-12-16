# baby 佬的脚本备份

作者 Baby（Yu9191）的三个模块及脚本。版权归作者所有，原许可协议见各子目录 `LICENSE`。

## 网易音乐

- 模块名称：`网易音乐`
- 模块描述：网易云音乐全面净化(自定义)去广告@Yu9191
- Surge 订阅地址（复制后到 Surge → 模块 → 安装模块）：

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/NeteasemusicAd/wyy.sgmodule

- 模块文件：[wyy.sgmodule](<https://github.com/githubdulong/Script/blob/master/BabyBackup/NeteasemusicAd/wyy.sgmodule>)
- 备份目录：[NeteasemusicAd](<https://github.com/githubdulong/Script/tree/master/BabyBackup/NeteasemusicAd>)
- 使用说明：[网易音乐使用说明](<https://github.com/githubdulong/Script/blob/master/BabyBackup/NeteasemusicAd/README.md>)

### 网易音乐使用说明

1. 在 Surge 中安装上面的模块。
2. 按 Surge 提示开启 MITM 并安装/信任证书（之前装过可忽略）。
3. 打开网易云音乐，侧边栏「创作者中心」下面会出现「去广告设置」入口，可开关底部/顶部 Tab、首页卡片，修改 Tab 名称和顺序；修改自动保存。
4. 详细说明和预览截图见上方「网易音乐使用说明」链接。

## 芒果净化

- 模块名称：`芒果净化`
- 模块描述：芒果TV全面净化(自定义)去广告@Yu9191
- Surge 订阅地址（复制后到 Surge → 模块 → 安装模块）：

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/MgtvAd/mgtv.sgmodule

- 模块文件：[mgtv.sgmodule](<https://github.com/githubdulong/Script/blob/master/BabyBackup/MgtvAd/mgtv.sgmodule>)
- 备份目录：[MgtvAd](<https://github.com/githubdulong/Script/tree/master/BabyBackup/MgtvAd>)
- 使用说明：[芒果净化使用说明](<https://github.com/githubdulong/Script/blob/master/BabyBackup/MgtvAd/README.md>)

### 芒果净化使用说明

1. 在 Surge 中安装上面的模块。
2. 按 Surge 提示开启 MITM 并安装/信任证书（之前装过可忽略）。
3. 彻底关闭芒果TV 后重新打开；开屏广告有本地缓存，第一次可能仍会出现一次。
4. 打开芒果TV，进入「我的」页最下面「去广告设置」，可逐项开关；修改自动保存。
5. 详细说明和功能列表见上方「芒果净化使用说明」链接。

## Siri 大模型

<img src="icons/siri-llm.png" width="112" align="right" alt="Siri 大模型图标">

- 项目作者：`baby`
- 模块名称：`Siri 大模型`
- 模块说明：把 Siri 的通用问答和画图（原本转给千问）改成用你自己的大模型，支持 Grok、Claude、GPT、Gemini、DeepSeek 和 OpenAI 兼容中转
- 支持工具：Surge、Loon、Quantumult X、Stash、Shadowrocket
- Surge 模块安装地址：

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/siri-llm/Siri.LLM.sgmodule

- Loon 插件安装地址：

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/siri-llm/Siri.LLM.lpx

- Quantumult X 远程重写地址：

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/siri-llm/Siri.LLM.quanx.conf

- Stash 覆写安装地址：

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/siri-llm/Siri.LLM.stoverride

- Shadowrocket 模块安装地址：

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/siri-llm/Siri.LLM.shadowrocket.sgmodule

- 备份目录：[siri-llm](<https://github.com/githubdulong/Script/tree/master/BabyBackup/siri-llm>)
- 项目说明：[siri-llm README](<https://github.com/githubdulong/Script/blob/master/BabyBackup/siri-llm/README.md>)
- 使用说明：[Siri 大模型使用说明](<https://github.com/githubdulong/Script/blob/master/BabyBackup/siri-llm/docs/USAGE.md>)

### Siri 大模型使用说明

1. 先按对应工具的说明开启 MITM 并信任证书，让 Siri 的流量走代理工具。
2. 复制上面的地址到 Surge / Loon / Quantumult X / Stash / Shadowrocket 中安装。
3. 在模块参数或设置面板里填写模型服务商与密钥；设置面板入口：iOS 设置 → 千问 → 反馈与申诉。
4. 详细参数、画图、自定义服务商和已知限制见上方「Siri 大模型使用说明」。

## 其他说明

- 模块名称、模块描述和 Surge 脚本条目名称已改为四字中文，脚本本身功能未改动。
- 所有脚本路径、图标和说明文档中的原始地址已改指向本备份目录。
- 如需 BoxJS 配置面板，可继续使用各备份目录内的 `.boxjs.json` 文件。
- 原仓库及旧图标源均已失效，图标已备份到本仓库 `BabyBackup/icons/`。
