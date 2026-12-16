import assert from "node:assert/strict";
import { test } from "node:test";
import { ARGUMENTS } from "../src/arguments.mjs";
import { parseArgument, resolveConfig } from "../src/config.mjs";
import { ENTRY_PATH, IMAGE_HOST, IMAGE_PATH, OAUTH_HOST, PANEL_PATH, PATTERNS, SIRI_HOST } from "../src/constants.mjs";
import { renderModule } from "../src/module.mjs";

const mod = renderModule({ version: "1.2.3", date: "2026-11-05 03:12:00" });
const lines = mod.split("\n");
const find = prefix => lines.find(line => line.startsWith(prefix));
const names = ARGUMENTS.map(a => a.name);

/** 取出脚本行里 argument= 之后的整段 */
const argumentOf = scriptName => find(`${scriptName} = `).split(", argument=")[1];
const timeoutOf = scriptName => Number(/timeout=(\d+)/.exec(find(`${scriptName} = `))[1]);

test("元信息：名称、分类、版本、说明，都没有 emoji", () => {
	assert.equal(find("#!name"), "#!name = Siri 大模型");
	assert.equal(find("#!category"), "#!category = AI");
	assert.equal(find("#!version"), "#!version = 1.2.3");
	assert.equal(find("#!date"), "#!date = 2026-11-05 03:12:00");
	assert.ok(find("#!desc = ").includes("Grok / Claude / ChatGPT / Gemini / DeepSeek"));
	assert.ok(find("#!desc = ").includes("反馈与申诉"), "简介里要告诉用户设置面板怎么打开");
	assert.ok(find("#!desc = ").includes("写作工具和视觉智能也一并接管，每一项都能单独开关"), "简介里要提到另外两类请求和开关");
	assert.ok(find("#!desc = ").includes("设置面板里还能添加自己的服务商"), "简介里要提到可以添加自定义服务商");
});

test("#!arguments：每个参数一项，名称只含字母数字下划线，默认值与参数表一致", () => {
	const declared = [...find("#!arguments = ").matchAll(/([A-Za-z0-9_]+):"([^"]*)"/g)].map(m => [m[1], m[2]]);
	assert.deepEqual(
		declared,
		ARGUMENTS.map(a => [a.name, a.value]),
	);
	assert.equal(new Set(names).size, names.length, "参数名不能重复");
	for (const { value } of ARGUMENTS) assert.ok(!/[",]/.test(value), "默认值里不能有引号和逗号");
	for (const name of ["ImageProvider", "ImageModel", "AccountText", "ComposePrompt"]) assert.ok(names.includes(name), `缺少参数 ${name}`);
});

test("#!arguments-desc：每个参数都有说明，说明不含真正的换行", () => {
	const desc = find("#!arguments-desc = ");
	// 各参数的说明之间用两个字面的 \n 隔开（不是真正的换行）
	const entries = desc.slice("#!arguments-desc = ".length).split("\\n\\n");
	assert.deepEqual(
		entries.map(entry => entry.slice(0, entry.indexOf(": "))),
		names,
	);
	assert.ok(desc.includes("\\n"));
	assert.ok(!desc.includes("\n"));
});

test("对话 / 账号信息 / 设置面板 / Surge 面板脚本的 argument 包含全部参数，并且能被脚本里的解析器原样读回（含特殊字符）", () => {
	const values = Object.fromEntries(names.map((name, i) => [name, `值${i} & = % + , ' {x} · 结尾`]));
	for (const script of ["SiriLLM.request", "SiriLLM.account", "SiriLLM.web", "SiriLLM.panel"]) {
		const template = argumentOf(script);
		for (const name of names) assert.ok(template.includes(`${name}="{{{${name}}}}"`), `${script} 缺少 ${name}`);
		// 模拟 Surge：把 {{{名称}}} 换成用户填的值
		const filled = template.replace(/\{\{\{([A-Za-z0-9_]+)\}\}\}/g, (_, name) => values[name]);
		assert.deepEqual(parseArgument(filled), Object.fromEntries(names.map(name => [name, values[name].trim()])));
	}
});

test("图片脚本只拿到日志等级，不拿密钥", () => {
	assert.equal(argumentOf("SiriLLM.image"), 'LogLevel="{{{LogLevel}}}"');
});

test("模块默认参数能被配置解析器正常处理：只缺密钥", () => {
	const defaults = parseArgument(names.map(name => `${name}="${ARGUMENTS.find(a => a.name === name).value}"`).join("&"));
	const cfg = resolveConfig(defaults);
	assert.equal(cfg.ok, false);
	assert.match(cfg.error, /GrokKey/);
	const ready = resolveConfig({ ...defaults, GrokKey: "k" });
	assert.equal(ready.ok, true);
	assert.equal(ready.image, null, "默认不画图");
	assert.equal(ready.accountText, "{model} · {balance}");
});

test("四条拦截规则各自只命中该命中的地址，且都不含逗号（Surge 用逗号分隔参数）", () => {
	const request = new RegExp(PATTERNS.request);
	assert.ok(request.test(`https://${SIRI_HOST}/v1/sessions/responses`));
	assert.ok(request.test(`https://${SIRI_HOST}/v1/sessions/responses?x=1`));
	assert.ok(request.test(`https://${SIRI_HOST}/v1/sessions/sess_367748ac-1d7d-4161-ad1c-f73cd2f93715/responses`), "追问发往带会话号的地址");
	assert.ok(request.test(`https://${SIRI_HOST}/v1/sessions/sess_367748ac-1d7d-4161-ad1c-f73cd2f93715/responses?x=1`));
	assert.ok(!request.test(`https://${SIRI_HOST}/v1/sessions/responses/abc`));
	assert.ok(!request.test(`https://${SIRI_HOST}/v1/sessions/sess_x/responses/abc`));
	assert.ok(!request.test(`https://${SIRI_HOST}/v1/sessions//responses`));
	assert.ok(!request.test(`https://${SIRI_HOST}/v1/sessions/a/b/responses`));
	assert.ok(!request.test(`https://${SIRI_HOST}/v1/sessions`));
	assert.ok(!request.test(`http://${SIRI_HOST}/v1/sessions/responses`));

	const account = new RegExp(PATTERNS.account);
	assert.ok(account.test(`https://${OAUTH_HOST}/gateway/oauth2/me`));
	assert.ok(!account.test(`https://${OAUTH_HOST}/gateway/oauth2/token`));
	assert.ok(!account.test(`https://${OAUTH_HOST}/gateway/oauth2/me/x`));

	const image = new RegExp(PATTERNS.image);
	const local = `https://${IMAGE_HOST}${IMAGE_PATH}0123456789abcdef0123456789abcdef`;
	assert.ok(image.test(`${local}.png`));
	assert.ok(image.test(`${local}.jpg?Expires=1`));
	assert.ok(image.test(`${local}.webp`));
	assert.ok(!image.test(`${local}.gif`));
	assert.ok(!image.test(`https://${IMAGE_HOST}/yabuli/image-generation/prod/final/20261105/a6a1d2df97c07a8fcd0b22f6dcdb9420.png`), "千问真实生成的图片不拦截");

	const web = new RegExp(PATTERNS.web);
	assert.ok(web.test(`https://${OAUTH_HOST}${ENTRY_PATH}`), "「反馈与申诉」页面");
	assert.ok(web.test(`https://${OAUTH_HOST}${ENTRY_PATH}?lang=zh`));
	assert.ok(web.test(`https://${OAUTH_HOST}${PANEL_PATH}?t=abc`), "面板页");
	assert.ok(web.test(`https://${OAUTH_HOST}${PANEL_PATH}api/state`), "面板接口");
	assert.ok(!web.test(`https://${OAUTH_HOST}${ENTRY_PATH}/x`));
	assert.ok(!web.test(`https://${OAUTH_HOST}/gateway/oauth2/me`), "账号接口归账号脚本管");
	assert.ok(!web.test(`https://${SIRI_HOST}${PANEL_PATH}`), "只拦账号接口所在的那个主机");

	for (const pattern of Object.values(PATTERNS)) assert.ok(!pattern.includes(","));
	for (const [name, pattern] of [["request", PATTERNS.request], ["account", PATTERNS.account], ["image", PATTERNS.image], ["web", PATTERNS.web]]) {
		assert.ok(find(`SiriLLM.${name} = `).includes(`pattern=${pattern},`), `${name} 的 pattern 要和常量一致`);
	}
});

test("五个脚本、面板、MITM 三段配置互相对得上", () => {
	assert.ok(lines.includes("[Script]") && lines.includes("[Panel]") && lines.includes("[MITM]"));
	assert.ok(find("SiriLLM = script-name=SiriLLM.panel,"), "面板引用的脚本名必须存在");
	assert.ok(find("SiriLLM.panel = type=generic,"));
	for (const name of ["request", "account", "image", "web"]) assert.ok(find(`SiriLLM.${name} = type=http-request,`), name);
	assert.equal(find("hostname = "), `hostname = %APPEND% ${SIRI_HOST}, ${OAUTH_HOST}, ${IMAGE_HOST}`);
});

test("请求脚本的超时比「最多等」的上限大，保证先由脚本自己报错而不是被 Surge 掐断；图片脚本用二进制模式", () => {
	const limit = resolveConfig({ GrokKey: "k", Timeout: "9999" }).timeout;
	assert.ok(timeoutOf("SiriLLM.request") > limit, `${timeoutOf("SiriLLM.request")} 应大于 ${limit}`);
	assert.ok(timeoutOf("SiriLLM.panel") >= 25, "面板要留够测试连通的时间");
	assert.ok(timeoutOf("SiriLLM.account") >= 10, "账号信息要留够查余额的时间");
	assert.ok(timeoutOf("SiriLLM.web") > 55, "设置面板里画图测试最多等 55 秒，脚本的超时要比它长");
	assert.ok(find("SiriLLM.web = ").includes("requires-body=1"), "面板接口要读请求体");
	assert.ok(find("SiriLLM.request = ").includes("requires-body=1"));
	assert.ok(find("SiriLLM.image = ").includes("binary-body-mode=1"));
	assert.ok(!find("SiriLLM.image = ").includes("requires-body"));
});

test("script-path：默认相对路径；给了网址前缀就拼成完整网址（不会出现双斜杠）", () => {
	for (const name of ["request", "account", "image", "web", "panel"]) assert.ok(find(`SiriLLM.${name} = `).includes(`script-path=SiriLLM.${name}.js,`), name);
	const online = renderModule({ version: "1", date: "d", scriptBase: "https://raw.example.com/me/repo/main/dist/" }).split("\n");
	for (const name of ["request", "account", "image", "web", "panel"]) {
		assert.ok(online.find(l => l.startsWith(`SiriLLM.${name} = `)).includes(`script-path=https://raw.example.com/me/repo/main/dist/SiriLLM.${name}.js,`), name);
	}
});
