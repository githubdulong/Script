# 芒果净化

去开屏、页面、播放器广告，屏蔽运营弹窗和各类推广入口，每一项都可单独开关。

> 基于芒果TV iOS 9.4.8 抓包编写。遇到问题请开 Issue，并附上 DEBUG 级别的日志。

## 截图

![去广告设置截图](docs/screenshots/preview.jpg)

## 订阅地址

### Surge / Egern 模块

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/MgtvAd/mgtv.sgmodule

### Quantumult X 远程重写

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/MgtvAd/mgtv.quanx.conf

### Loon 插件

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/MgtvAd/mgtv.lpx

### Stash 覆写

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/MgtvAd/mgtv.stoverride

### 其他平台（Shadowrocket 等）

请用 [Script-Hub](https://github.com/Script-Hub-Org/Script-Hub/wiki) 把上面的 `.sgmodule` 转换为目标平台格式后订阅。

### BoxJS 订阅

https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/MgtvAd/mgtv.boxjs.json

## 功能

| 开关 | 去掉什么 |
|---|---|
| 开屏广告 | 开屏广告与素材预加载 |
| 页面广告 | 首页、频道、我的页的横幅和信息流 |
| 播放器广告 | 贴片、中插、暂停、弹幕、进度条广告 |
| 服务端广告开关 | 关闭服务端下发的广告开关 |
| 频道与片库广告位 | 频道悬浮与片库里的广告位 |
| 运营弹窗 | 打开 App 时的活动弹窗 |
| 下拉二楼 | 下拉出现的「二楼」入口 |
| 会员推广入口 | 「开通 VIP」条等推广入口 |
| 我的页横幅与游戏记录 | 我的页横幅与游戏记录卡片 |
| AI 玩空间与热门作品 | 「AI玩空间」入口与「热门作品」 |
| AI 悬浮助手 | 悬浮的 AI 机器人 |
| 底部「周边」标签 | 底部导航里的「周边」 |
| 首页「芒果卡」挂件 | 首页左下角的挂件 |
| 播放页「周边大放送」 | 播放页里的周边模块 |

另外屏蔽广告监测与素材域名。默认全部开启，可在模块 / 插件参数里改，也可以用 BoxJS 改（优先级更高）。

## 会员 ticket（可选）

在 BoxJS 或「去广告设置」的「会员」里填写 ticket，播放接口请求里的 ticket 会替换成它；留空则不修改。

## App 内设置

「我的」页最下面有「去广告设置」，点进去可以直接开关每一项，修改自动保存。与 BoxJS 共用同一份设置；「恢复默认」会回到模块 / 插件里的默认值。

## 使用

1. 订阅上面对应平台的地址，开启 MitM，安装并信任证书。
2. 彻底关闭芒果TV 后重新打开。开屏广告有本地缓存，第一次可能还会出现一次。
3. 不想去掉某一项，把对应开关改成「保留」。

## 免责声明

本项目仅供学习交流使用，请在合法合规的前提下使用，并在下载后 24 小时内删除。
所有内容与芒果TV 及其关联公司无关，使用产生的任何后果由使用者自行承担。

## License

MIT
