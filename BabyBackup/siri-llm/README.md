<p align="center">
  <img src="../icons/siri-llm.png" width="180" alt="Siri 大模型图标">
</p>

<h1 align="center">Siri 大模型</h1>

<p align="center">
  <img src="https://img.shields.io/badge/Surge-%E6%94%AF%E6%8C%81-orange?style=flat-square" alt="Surge">
  <img src="https://img.shields.io/badge/Loon-%E6%94%AF%E6%8C%81-blue?style=flat-square" alt="Loon">
  <img src="https://img.shields.io/badge/Quantumult%20X-%E6%94%AF%E6%8C%81-brightgreen?style=flat-square" alt="Quantumult X">
  <img src="https://img.shields.io/badge/Stash-%E6%94%AF%E6%8C%81-purple?style=flat-square" alt="Stash">
  <img src="https://img.shields.io/badge/Shadowrocket-%E6%94%AF%E6%8C%81-0ea5e9?style=flat-square" alt="Shadowrocket">
</p>

> 作者：baby。当前由 [githubdulong/Script](<https://github.com/githubdulong/Script/tree/master/BabyBackup/siri-llm>) 的 `BabyBackup/siri-llm` 目录备份维护。

Surge、Loon、Quantumult X、Stash、Shadowrocket 通用：把 Siri 的通用问答和画图改成用你自己的大模型，不需要服务器。

写作工具的「撰写」和视觉智能也一并接管，每一项都能单独开关，关掉的原样交给千问。
支持 Grok、Claude、GPT、Gemini、DeepSeek，以及 OpenAI 兼容和 Claude 格式的中转，还能添加自己的服务商。

## 打开方法

装好并开启 MITM 后，打开 iOS 设置 → 千问 → 反馈与申诉，浏览器会直接打开设置面板。
模型、密钥、提示词和每一项开关都在里面改，Surge、Loon、Stash 也可以在模块 / 插件 / 覆写参数里填。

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

覆写参数需要 Stash 5.0 及以上。

### Shadowrocket 模块

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/siri-llm/Siri.LLM.shadowrocket.sgmodule

在 Shadowrocket → 配置 → 模块 → `+` 中导入并启用，开启 HTTPS 解密（MITM）并信任证书后，通过「iOS 设置 → 千问 → 反馈与申诉」进入设置面板填写服务商和密钥。

Surge 和 Stash 的脚本默认一天更新一次，想马上用新版，在工具里手动更新。

参数、画图、自定义服务商等见[使用说明](docs/USAGE.md)，自己构建见[开发说明](docs/DEVELOPMENT.md)。

> 真机验证过：Surge 和 Loon 的文字回答，视觉智能；续聊和 Gemini 画图的写法由 [@Rabbit-Spec](https://github.com/Rabbit-Spec) 在 iOS 和 Mac 上测试过；Quantumult X 的远程重写导入由 [@macdaox](https://github.com/macdaox) 在真机上测试过。
> 其余画图、写作工具、账号名，Quantumult X 导入之后的运行，以及 Stash 没在真机上用过，依据抓包、官方文档和自动测试编写；设置面板换了新界面，还没有在真机上看过。

## 免责声明

本项目仅供学习交流使用，请在合法合规的前提下使用。
与千问及其关联公司无关，使用产生的任何后果由使用者自行承担。

## License

[MIT license](LICENSE)

脚本里打包了 [@nsnanocat/util](https://github.com/NSNanoCat/util)（Apache-2.0），见 [NOTICE](NOTICE)。

## 致谢

- [@Rabbit-Spec](https://github.com/Rabbit-Spec)：提交了续聊、Gemini 原生画图和断流重试的修复，重做了设置面板的界面，并在 iOS 和 Mac 上测试。
- [@macdaox](https://github.com/macdaox)：提交了 Quantumult X 远程重写导入报错的修复（去掉配置文件的段头），并在真机上测试。
