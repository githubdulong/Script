<p align="center">
  <img src="../icons/siri-llm.png" width="180" alt="Siri 大模型图标">
</p>

<h1 align="center">Siri 大模型</h1>

<p align="center">把 Siri 的通用问答和画图改成你自己的大模型</p>

<p align="center">
  <img src="https://img.shields.io/badge/Surge-%E6%94%AF%E6%8C%81-orange?style=flat-square" alt="Surge">
  <img src="https://img.shields.io/badge/Loon-%E6%94%AF%E6%8C%81-blue?style=flat-square" alt="Loon">
  <img src="https://img.shields.io/badge/Quantumult%20X-%E6%94%AF%E6%8C%81-brightgreen?style=flat-square" alt="Quantumult X">
  <img src="https://img.shields.io/badge/Stash-%E6%94%AF%E6%8C%81-purple?style=flat-square" alt="Stash">
</p>

> 原作者：baby。原仓库已不可访问，当前版本由 [githubdulong/Script](<https://github.com/githubdulong/Script/tree/master/BabyBackup/siri-llm>) 的 `BabyBackup/siri-llm` 目录备份维护。

Surge、Loon、Quantumult X、Stash 通用：把 Siri 的通用问答和画图（原本转给千问）改成用你自己的大模型，写作工具里的「撰写」和视觉智能也一并接管，每一项都能单独开关，关掉的原样交给千问。

支持 Grok、Claude、GPT、Gemini、DeepSeek，以及 OpenAI 兼容和 Claude 格式的中转，设置面板里还能添加自己的服务商。不需要服务器，脚本全部在手机本地运行。

模块自带网页设置面板：打开 iOS 设置 → 千问 → 反馈与申诉，浏览器会直接打开，模型、密钥、提示词和开关都在里面改。Surge 和 Loon 也可以在模块 / 插件参数里填，Quantumult X 和 Stash 只用设置面板。状态看 Surge 面板或 Stash 首页的磁贴。

文字回答已在 iOS 27.3 的 Surge 真机验证，Loon 上的文字回答和设置面板也正常；画图、写作工具、视觉智能和设置页账号名尚无真机验证，目前依据真实抓包和自动测试。Quantumult X、Stash 的版本没在真机上用过，依据官方文档和自动测试。

## 安装

先开启 MITM 并信任证书，让 Siri 的流量走代理工具，然后按你用的工具安装。

### Surge 模块

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/siri-llm/Siri.LLM.sgmodule

### Loon 插件

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/siri-llm/Siri.LLM.lpx

### Quantumult X 远程重写

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/siri-llm/Siri.LLM.quanx.conf

### Stash 覆写

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/siri-llm/Siri.LLM.stoverride

Surge 和 Stash 的脚本默认一天更新一次，想马上用新版，在工具里手动更新。

参数、画图、自定义服务商等见[使用说明](docs/USAGE.md)，自己构建见[开发说明](docs/DEVELOPMENT.md)。

## 免责声明

本项目仅供学习交流使用，请在合法合规的前提下使用。
与千问及其关联公司无关，使用产生的任何后果由使用者自行承担。

## License

[MIT license](LICENSE)

脚本里打包了 [@nsnanocat/util](https://github.com/NSNanoCat/util)（Apache-2.0），见 [NOTICE](NOTICE)。
