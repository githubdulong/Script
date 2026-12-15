<p align="center">
  <img src="../icons/siri-llm.png" width="180" alt="Siri 大模型图标">
</p>

<h1 align="center">Siri 大模型</h1>

<p align="center">
  <img src="https://img.shields.io/badge/Surge-%E6%94%AF%E6%8C%81-orange?style=flat-square" alt="Surge">
  <img src="https://img.shields.io/badge/Loon-%E6%94%AF%E6%8C%81-blue?style=flat-square" alt="Loon">
  <img src="https://img.shields.io/badge/Quantumult%20X-%E6%94%AF%E6%8C%81-brightgreen?style=flat-square" alt="Quantumult X">
  <img src="https://img.shields.io/badge/Stash-%E6%94%AF%E6%8C%81-purple?style=flat-square" alt="Stash">
</p>

> 作者：baby。当前由 [githubdulong/Script](<https://github.com/githubdulong/Script/tree/master/BabyBackup/siri-llm>) 的 `BabyBackup/siri-llm` 目录备份维护。

Surge、Loon、Quantumult X、Stash 通用：把 Siri 的通用问答和画图改成用你自己的大模型，不需要服务器。

写作工具的「撰写」和视觉智能也一并接管，每一项都能单独开关，关掉的原样交给千问。支持 Grok、Claude、GPT、Gemini、DeepSeek，以及 OpenAI 兼容和 Claude 格式的中转，还能添加自己的服务商。

## 打开方法

装好并开启 MITM 后，打开 iOS 设置 → 千问 → 反馈与申诉，浏览器会直接打开设置面板。模型、密钥、提示词和每一项开关都在里面改，Surge 和 Loon 也可以在模块 / 插件参数里填。

## 安装

先开启 MITM 并信任证书，再按你用的工具安装。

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

真机验证过：Surge 和 Loon 的文字回答，Loon 的设置面板。画图、写作工具、视觉智能、账号名，以及 Quantumult X、Stash 没在真机上用过，依据抓包、官方文档和自动测试编写。

## 免责声明

本项目仅供学习交流使用，请在合法合规的前提下使用。与千问及其关联公司无关，使用产生的任何后果由使用者自行承担。

## License

[MIT license](LICENSE)

脚本里打包了 `@nsnanocat/util`（Apache-2.0），见 [NOTICE](NOTICE)。
