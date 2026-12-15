#!name= 网易音乐
#!desc= 网易云音乐全面净化(自定义)去广告@Yu9191
#!system= ios
#!category= 网易云音乐
#!arguments= 隐藏底部标签开关↓:--,发现:0,漫游:1,笔记:0,关注:1,搜索:1,首页自定义名称:0,我的自定义名称:0,漫游自定义名称:0,笔记自定义名称:0,发现自定义名称:0,隐藏顶部标签开关↓:--,心动:1,音乐:0,播客:0,听书:0,活动Tab:0,隐藏首页卡片开关↓:--,问候语:0,每日推荐:0,推荐歌单:0,最近常听:0,音乐合伙人:0,雷达歌单:1,排行榜:0,推荐专属歌单:0,你的专属歌单:1,私房推荐歌曲:1,红心相似歌曲:1
#!arguments-desc= 底部Tab: 1=隐藏, 0=显示\n自定义名称: 留空则保持原名，填写则替换显示\n顶部Tab: 0=隐藏, 1=显示 (默认只留 心动 + 推荐)\n首页卡片: 1=显示, 0=隐藏
#!date= 2026-11-25
#!icon= https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/icons/netease.png

[Script]
# 通用接口 | 评论区、广告、红点等
网易广告 = type=http-response,pattern=^https?:\/\/(ipv4|interface\d?)\.music\.163\.com\/x?e?api\/(batch|v\d\/resource\/comment\/floor\/get|v1\/user\/info|resource\/comments\/reply\/preload|comment\/feed\/inserted\/resources\/combined),requires-body=1,max-size=0,timeout=20,binary-body-mode=1,script-path=https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/NeteasemusicAd/wyyad.js

# 免流推广弹窗清空
流量弹窗 = type=http-response,pattern=^https?:\/\/(ipv4|interface\d?)\.music\.163\.com\/x?e?api\/sp\/flow\/popup\/query,requires-body=1,max-size=0,timeout=20,binary-body-mode=1,script-path=https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/NeteasemusicAd/wyyad.js

# 底部 Tab (支持自定义名称)
底部标签 = type=http-response,pattern=^https?:\/\/(ipv4|interface\d?)\.music\.163\.com\/x?e?api\/link\/home\/framework\/tab,requires-body=1,max-size=0,timeout=20,binary-body-mode=1,script-path=https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/NeteasemusicAd/wyyad.js, argument=FX={{{发现}}}&MY={{{漫游}}}&DT={{{笔记}}}&GZ={{{关注}}}&SOU={{{搜索}}}&SY_NAME={{{首页自定义名称}}}&WD_NAME={{{我的自定义名称}}}&MY_NAME={{{漫游自定义名称}}}&DT_NAME={{{笔记自定义名称}}}&FX_NAME={{{发现自定义名称}}}

# 顶部 Tab (支持自定义名称)
顶部标签 = type=http-response,pattern=^https?:\/\/(ipv4|interface\d?)\.music\.163\.com\/x?e?api\/link\/home\/framework\/top\/tab,requires-body=1,max-size=0,timeout=20,binary-body-mode=1,script-path=https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/NeteasemusicAd/wyyad.js, argument=XD={{{心动}}}&YY={{{音乐}}}&BK={{{播客}}}&TS={{{听书}}}&HDTAB={{{活动Tab}}}

# 收银台广告
收银广告 = type=http-response,pattern=^https?:\/\/((ipv4|interface\d?)\.)?music\.163\.com\/x?e?api\/vipactivity\/app\/cashier\/setting\/get,requires-body=1,max-size=0,timeout=20,binary-body-mode=1,script-path=https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/NeteasemusicAd/wyyad.js

# 首页推荐 (问候语、排行榜、雷达等)
首页推荐 = type=http-response,pattern=^https?:\/\/(ipv4|interface\d?)\.music\.163\.com\/x?e?api\/(homepage\/block\/page|link\/page\/rcmd\/(resource\/show|block\/resource\/multi\/refresh)),requires-body=1,max-size=0,timeout=20,binary-body-mode=1,script-path=https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/NeteasemusicAd/wyyad.js, argument=PRGG={{{问候语}}}&PRDRD={{{每日推荐}}}&PRSCVPT={{{推荐歌单}}}&PRST={{{最近常听}}}&HMPR={{{音乐合伙人}}}&PRRR={{{雷达歌单}}}&PRRK={{{排行榜}}}&PRMST={{{推荐专属歌单}}}&PRCN={{{你的专属歌单}}}&PRPRS={{{私房推荐歌曲}}}&PRRSS={{{红心相似歌曲}}}

# 发现页
发现页面 = type=http-response,pattern=^https?:\/\/(ipv4|interface\d?)\.music\.163\.com\/x?e?api\/link\/page\/discovery\/resource\/show,requires-body=1,max-size=0,timeout=20,binary-body-mode=1,script-path=https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/NeteasemusicAd/wyyad.js

# 我的页横幅 / 侧边栏入口
我的页面 = type=http-response,pattern=^https?:\/\/(ipv4|interface\d?)\.music\.163\.com\/x?e?api\/link\/position\/show\/resource,requires-body=1,max-size=0,timeout=20,binary-body-mode=1,script-path=https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/NeteasemusicAd/wyyad.js

# 关注列表 (显示未关注)
关注列表 = type=http-response,pattern=^https?:\/\/(ipv4|interface\d?)\.music\.163\.com\/x?e?api\/user\/follow\/users\/mixed\/get,requires-body=1,max-size=0,timeout=20,binary-body-mode=1,script-path=https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/NeteasemusicAd/wyyad.js

# App 内设置页
净化设置 = type=http-request,pattern=^https?:\/\/music\.163\.com\/wyy-settings,requires-body=0,timeout=20,script-path=https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/NeteasemusicAd/wyyad.js

[Rule]
DOMAIN,iadmusicmat.music.126.net,REJECT-NO-DROP
DOMAIN,iadmat.nosdn.127.net,REJECT-NO-DROP
DOMAIN,iadmatapk.nosdn.127.net,REJECT-NO-DROP
DOMAIN,httpdns.n.netease.com,REJECT-NO-DROP
DOMAIN,httpdns.music.163.com,REJECT-NO-DROP

[Map Local]
^https?:\/\/(ipv4|interface\d?)\.music\.163.com\/x?e?api\/ad data-type=text data="{}"
^https?:\/\/interface\d?\.music\.163\.com\/[wx]?e?api\/(?:side-bar\/mini-program\/music-service\/account|delivery\/(batch-deliver|deliver)|moment\/tab\/info\/get|yunbei\/account\/entrance\/get) data-type=text data="{}"
^https?:\/\/music\.163\.com\/x?eapi\/delivery\/(batch-deliver|deliver) data-type=text data="{}"
^https?:\/\/interface\d?\.music\.163\.com\/x?eapi\/(?:resource\/comments?\/musiciansaid|community\/friends\/fans-group\/artist\/group\/get|user\/sub\/artist|music\/songshare\/text\/recommend\/get|mine\/applet\/redpoint|resniche\/position\/play\/new\/get) data-type=text data="{}"
^https?:\/\/interface\d?\.music\.163.com\/[wx]?e?api\/search\/default data-type=text data="{}"
^https?:\/\/interface\d?\.music\.163.com\/[wx]?e?api\/(?:search\/(chart|rcmd\/keyword|specialkeyword)|resource-exposure\/|activity\/bonus\/playpage\/time\/query) data-type=text data="{}"
^https?:\/\/interface\d?\.music\.163.com\/x?eapi\/(?:mlivestream\/entrance\/playpage|link\/(position\/show\/strategy|scene\/show)|ios\/version|v\d\/content\/exposure\/comment\/banner) data-type=text data="{}"
^https?:\/\/interface\d?\.music\.163\.com\/store\/x?e?api\/(webconfig|entryconfig) data-type=text data="{}"

[MITM]
hostname = %APPEND% music.163.com, interface.music.163.com, interface3.music.163.com, interface9.music.163.com, httpdns.n.netease.com, ipv4.music.163.com