import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { PROVIDERS } from "./src/providers.mjs";
import { createSurge } from "./test/surge-env.mjs";

/**
 * 在电脑上用「打包好的脚本」真实调用一次模型（可选：画图），不用等手机上的 Siri 试。
 * 先 npm run build，然后：
 *
 *   E2E_PROVIDER=deepseek E2E_KEY=你的密钥 node e2e.mjs
 *   E2E_PROVIDER=relay E2E_URL=https://example.com/v1 E2E_MODEL=gpt-4o E2E_KEY=你的密钥 node e2e.mjs "你想问的话"
 *   E2E_PROVIDER=deepseek E2E_KEY=对话密钥 E2E_IMAGE_PROVIDER=openai E2E_IMAGE_KEY=画图密钥 node e2e.mjs "画一只小企鹅"
 *
 * 环境变量：
 *   E2E_PROVIDER      对话用哪一家（默认 grok）；E2E_KEY 密钥；E2E_MODEL 模型名（可选）
 *   E2E_URL、E2E_FORMAT   仅 relay：地址和格式（openai / anthropic）
 *   E2E_IMAGE_PROVIDER    画图用哪一家（grok / openai / gemini / relay），不设就不画图；E2E_IMAGE_MODEL 模型名（可选）
 *   E2E_IMAGE_KEY         画图那一家的密钥；和对话是同一家时可以不设
 *
 * 会依次演示：问一句话 → 模块里「账号信息」脚本显示什么名字 → 面板点一下刷新后的样子；
 * 生成了图片的话，还会用「本地图片」脚本把图取回来存到临时目录。
 * 只会访问你指定的服务；密钥只从环境变量读取，面板里只显示遮蔽后的样子。
 * 注意：这里没有 Surge 的策略 / 代理，访问不了的服务商要在能直连的网络下试。
 */
const provider = process.env.E2E_PROVIDER ?? "grok";
const preset = PROVIDERS[provider];
if (!preset) {
	console.error(`E2E_PROVIDER 只能是：${Object.keys(PROVIDERS).join("、")}`);
	process.exit(1);
}
const question = process.argv[2] ?? "嘿Siri，用一句话介绍你自己，并告诉我你是什么模型。";
const args = { Provider: provider, [`${preset.arg}Key`]: process.env.E2E_KEY ?? "" };
if (process.env.E2E_MODEL) args[`${preset.arg}Model`] = process.env.E2E_MODEL;
if (provider === "relay") Object.assign(args, { RelayURL: process.env.E2E_URL ?? "", RelayFormat: process.env.E2E_FORMAT ?? "openai" });
const imageProvider = process.env.E2E_IMAGE_PROVIDER;
if (imageProvider) {
	args.ImageProvider = imageProvider;
	if (process.env.E2E_IMAGE_MODEL) args.ImageModel = process.env.E2E_IMAGE_MODEL;
	const imagePreset = PROVIDERS[imageProvider];
	if (imagePreset && process.env.E2E_IMAGE_KEY) args[`${imagePreset.arg}Key`] = process.env.E2E_IMAGE_KEY;
}
const argument = Object.entries(args)
	.map(([key, value]) => `${key}="${value}"`)
	.join("&");

// 所有脚本共用一个 Surge 环境，这样面板和账号信息能看到刚才那次请求留下的状态
const surge = createSurge({ allowExternal: true });

/** 在只有 Surge 全局变量的沙盒里运行打包文件，返回 $done 收到的内容 */
function runBundle(file, extra) {
	surge.done.length = 0;
	const sandbox = { ...surge.globals, console: { log() {} }, setTimeout, clearTimeout, $argument: argument, ...extra };
	vm.createContext(sandbox);
	vm.runInContext(readFileSync(new URL(`./dist/${file}`, import.meta.url), "utf8"), sandbox);
	return surge.waitDone();
}

const DELTA = "session.response.choices[].items[].message.content[].text.value.delta";
const IMAGE_ADDED = "session.response.choices[].items[].image_generator_call.images[].added";
const body = JSON.stringify({ input: [{ type: "message", message: { role: "user", content: [{ type: "text", text: question }] } }] });
const started = Date.now();
const out = await runBundle("SiriLLM.request.js", { $request: { url: "https://prod-yabuli.qianwen.com/v1/sessions/responses", method: "POST", headers: {}, body } });
const seconds = ((Date.now() - started) / 1000).toFixed(1);

if (!out.response) {
	console.log("请求被原样放行了（没看懂请求体）。");
	process.exit(1);
}
const events = [...out.response.body.matchAll(/^data: (.*)$/gm)].map(match => JSON.parse(match[1]));
const deltas = events.filter(event => DELTA in event);
const parsed = JSON.parse(deltas.map(event => event[DELTA].delta).join(""));
const imageEvent = events.find(event => IMAGE_ADDED in event);
console.log(`服务商：${preset.label}    用时：${seconds} 秒    事件数：${events.length}    回答字数：${parsed.content.length}`);
console.log(`响应头：${JSON.stringify(out.response.headers)}`);
console.log("回答：");
console.log(parsed.content.slice(0, 400));

if (imageEvent) {
	const url = imageEvent[IMAGE_ADDED].image.url;
	const info = events.map(event => event["session.response.choices[].items[].message.content[].added"]?.content?.image_generator_image).find(Boolean);
	console.log(`\n图片：${url}\n尺寸：${info?.width} x ${info?.height}`);
	const served = await runBundle("SiriLLM.image.js", { $request: { url, method: "GET", headers: {} } });
	const bytes = Buffer.from(served.response.body);
	const file = join(tmpdir(), `siri-llm-e2e-${Date.now()}.${served.response.headers["Content-Type"] === "image/jpeg" ? "jpg" : served.response.headers["Content-Type"] === "image/webp" ? "webp" : "png"}`);
	writeFileSync(file, bytes);
	console.log(`本地图片脚本返回：状态 ${served.response.status}，${served.response.headers["Content-Type"]}，${bytes.length} 字节\n已存到：${file}`);
}

const account = await runBundle("SiriLLM.account.js", { $request: { url: "https://oauth2-open.qianwen.com/gateway/oauth2/me", method: "GET", headers: {} } });
console.log(`\n设置页里的账号名：${JSON.parse(account.response.body).name}`);

const panel = await runBundle("SiriLLM.panel.js", { $trigger: "button" });
console.log(`\n面板（点了刷新按钮，颜色 ${panel.style}）：\n${panel.content}`);
