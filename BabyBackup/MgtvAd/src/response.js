// 脚本入口：响应阶段走 Response；请求阶段根据 URL 分发
import { $app, Console, done } from "@nsnanocat/util";
import database from "./database.mjs";
import setENV from "./function/setENV.mjs";
import { Response } from "./process/Response.mjs";
import { ticketReplace } from "./process/handlers/video.mjs";
import { SettingsPage } from "./process/settingsPage.mjs";

// $response 由宿主注入，请求阶段不存在
const isRequestPhase = typeof $response === "undefined";

!(async () => {
  if (isRequestPhase) {
    if (/\/mgtv-ad-settings/.test($request.url)) {
      const page = await SettingsPage($request);
      // QX 直接返回 {status, headers, body}，其余平台包在 response 里
      return $app === "Quantumult X" ? page : { response: page };
    }
    // video/source：用 BoxJS 存的 ticket 替换 Query 参数
    const { TICKET } = setENV(database);
    const newUrl = ticketReplace($request.url, TICKET);
    if (newUrl) Console.info(`[MGTV] ticket 已替换 ${$request.url.replace(/\?.*$/, "")}`);
    return newUrl ? { url: newUrl } : {};
  }
  return Response($request, $response);
})()
  .catch(e => {
    Console.error(`[MGTV] 脚本异常: ${e?.message || e}`);
    return {};
  })
  .then(out => done(out ?? {}));
