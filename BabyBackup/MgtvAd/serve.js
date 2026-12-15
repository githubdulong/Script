// 本地测试服务：node serve.js [端口]；配置里的 GitHub 链接按请求地址改写成本机地址
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "./test/harness.js";

const dir = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[2] || process.env.PORT || 8787);
const RAW = "https://raw.githubusercontent.com/githubdulong/Script/master/BabyBackup/MgtvAd/";
const FILES = {
  "mgtv.sgmodule": "text/plain",
  "mgtv.lpx": "text/plain",
  "mgtv.quanx.conf": "text/plain",
  "mgtv.stoverride": "text/plain",
  "mgtv.boxjs.json": "application/json",
  "mgtvad.js": "application/javascript"
};

// 设置页预览：在沙箱里跑 mgtvad.js，存储放内存，重启清空，不影响真机
const mem = new Map();

const lan = () => Object.values(os.networkInterfaces()).flat().filter(i => i.family === "IPv4" && !i.internal).map(i => i.address);
const stamp = () => new Date().toTimeString().slice(0, 8);

http.createServer(async (req, res) => {
  const name = decodeURIComponent(req.url.split("?")[0].slice(1));
  const who = (req.socket.remoteAddress || "").replace("::ffff:", "");
  const send = (code, type, body) => {
    const buf = Buffer.from(body);
    res.writeHead(code, { "Content-Type": `${type}; charset=utf-8`, "Content-Length": buf.length, "Cache-Control": "no-store" });
    res.end(buf);
    console.log(`${stamp()} ${who} ${req.method} /${name} ${code}`);
  };
  try {
    const base = `http://${req.headers.host}/`;
    if (name === "") return send(200, "text/plain", Object.keys(FILES).map(f => base + f).join("\n") + "\n" + base + "mgtv-ad-settings\n");
    if (name.startsWith("mgtv-ad-settings")) {
      const code = fs.readFileSync(path.join(dir, "mgtvad.js"), "utf8");
      const { out } = await run(code, { request: { url: `https://mobile.api.mgtv.com${req.url}`, headers: req.headers }, store: mem });
      return send(out.response.status, out.response.headers["Content-Type"].split(";")[0], out.response.body);
    }
    if (!Object.hasOwn(FILES, name)) return send(404, "text/plain", "not found\n");
    const text = fs.readFileSync(path.join(dir, name), "utf8");
    send(200, FILES[name], text.split(RAW).join(base));
  } catch (e) {
    send(500, "text/plain", `${e.message}\n`);
  }
}).listen(PORT, "0.0.0.0", () => {
  console.log(`本地服务已启动，端口 ${PORT}`);
  for (const ip of lan()) for (const f of Object.keys(FILES)) console.log(`  http://${ip}:${PORT}/${f}`);
  for (const ip of lan()) console.log(`  http://${ip}:${PORT}/mgtv-ad-settings  (设置页预览)`);
});
