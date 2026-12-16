import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { bundleOptions } from "./bundle-options.mjs";
import { renderLoon, renderModule, renderQuanX, renderShadowrocket, renderStash } from "./src/module.mjs";

/**
 * 构建：把入口打成各个代理工具都能直接加载的单文件脚本（dist/），
 * 并生成五个工具的配置文件：Siri.LLM.sgmodule（Surge）、.lpx（Loon）、.quanx.conf（Quantumult X）、.stoverride（Stash）、.shadowrocket.sgmodule（Shadowrocket）。
 *
 * 环境变量 SCRIPT_BASE：脚本所在网址的前缀，例如 https://raw.githubusercontent.com/你/仓库/main/dist
 *   - 设置了：配置里的脚本路径是完整网址，装的时候各个工具自动下载脚本；
 *   - 没设置：脚本路径是文件名，把 Surge 模块和 dist 里的 .js 放进 Surge 配置目录即可（其余工具建议用网址）。
 */
const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const scriptBase = process.env.SCRIPT_BASE ?? "";

mkdirSync("dist", { recursive: true });
await build({ ...bundleOptions, logLevel: "info" });

const pad = n => String(n).padStart(2, "0");
const now = new Date();
const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
const options = { version, date, scriptBase };
const files = {
	"Siri.LLM.sgmodule": renderModule(options),
	"Siri.LLM.lpx": renderLoon(options),
	"Siri.LLM.quanx.conf": renderQuanX(options),
	"Siri.LLM.stoverride": renderStash(options),
	"Siri.LLM.shadowrocket.sgmodule": renderShadowrocket(options),
};
for (const [file, text] of Object.entries(files)) writeFileSync(file, text);
console.log(`配置：${Object.keys(files).join("、")}（脚本路径：${scriptBase ? `${scriptBase}/…` : "文件名"}）`);
