import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { resolveConfig } from "../src/config.mjs";
import { USER_AGENT } from "../src/constants.mjs";
import { IMAGE_TOOL } from "../src/image.mjs";
import { UpstreamError, apiRoot, authHeaders, buildRequest, callModel, imageRejected, mergeHeaders, parseResponse, requestHeaders, stripThinking } from "../src/llm.mjs";
import { reply, startUpstream } from "./helpers.mjs";

const text = t => ({ role: "user", parts: [{ type: "text", text: t }] });
const withImage = { role: "user", parts: [{ type: "text", text: "这是什么" }, { type: "image", mime: "image/jpeg", data: "QUJD" }] };
const said = { role: "assistant", parts: [{ type: "text", text: "嗨" }] };

/** 一份自定义服务商（编号 ab12cd），fields 是它的设置项，args 是别的参数 */
const custom = (fields = {}, args = {}) =>
	resolveConfig({
		Provider: "custom:ab12cd",
		CustomIds: "ab12cd",
		Custom_ab12cd_URL: "https://r.test/v1",
		Custom_ab12cd_Model: "m1",
		Custom_ab12cd_Key: "k1",
		...Object.fromEntries(Object.entries(fields).map(([field, value]) => [`Custom_ab12cd_${field}`, value])),
		...args,
	});

test("authHeaders：OpenAI 用 Bearer；Azure 用 api-key；Claude 官方只带 x-api-key，第三方（中转、自定义服务商）两种都带；没有密钥就不带", () => {
	assert.deepEqual(authHeaders({ format: "openai", provider: "grok", key: "k" }), { Authorization: "Bearer k" });
	assert.deepEqual(authHeaders({ format: "responses", provider: "custom:a", key: "k" }), { Authorization: "Bearer k" });
	assert.deepEqual(authHeaders({ format: "azure", provider: "custom:a", key: "k" }), { "api-key": "k" });
	assert.deepEqual(authHeaders({ format: "openai", provider: "grok", key: "" }), {}, "没有密钥就不带认证头");
	assert.deepEqual(authHeaders({ format: "azure", key: "" }), {});
	assert.deepEqual(authHeaders({ format: "anthropic", provider: "claude", key: "k" }), { "anthropic-version": "2023-06-01", "x-api-key": "k" });
	assert.deepEqual(authHeaders({ format: "anthropic", provider: "custom:a", key: "k", thirdParty: true }), { "anthropic-version": "2023-06-01", "x-api-key": "k", Authorization: "Bearer k" });
	assert.deepEqual(authHeaders({ format: "anthropic", provider: "relay", key: "k" }), { "anthropic-version": "2023-06-01", "x-api-key": "k", Authorization: "Bearer k" }, "旧的中转写法照旧");
	assert.deepEqual(authHeaders({ format: "anthropic", provider: "custom:a", key: "", thirdParty: true }), { "anthropic-version": "2023-06-01" });
});

test("mergeHeaders：后面的覆盖前面的，名字不分大小写，不会同一个头出现两次；不改原对象", () => {
	const base = { "User-Agent": "A", Accept: "x", Authorization: "Bearer 1" };
	assert.deepEqual(mergeHeaders(base, { "user-agent": "B", "X-New": "1", authorization: "Bearer 2" }), { Accept: "x", "user-agent": "B", "X-New": "1", authorization: "Bearer 2" });
	assert.deepEqual(base, { "User-Agent": "A", Accept: "x", Authorization: "Bearer 1" });
	assert.deepEqual(mergeHeaders(base, undefined), base);
	assert.deepEqual(mergeHeaders(base, {}), base);
});

test("requestHeaders：默认带 Accept 和程序自己的 User-Agent；自定义服务商的 User-Agent、额外请求头盖在上面", () => {
	const plain = requestHeaders({ format: "openai", key: "k" });
	assert.deepEqual(plain, { Accept: "application/json", "User-Agent": USER_AGENT, Authorization: "Bearer k" });
	const cfg = custom({ UserAgent: "Claude-Code/1.0", Headers: "HTTP-Referer: https://x.test\nuser-agent: overridden\nAuthorization: Bearer own" });
	assert.equal(cfg.userAgent, "Claude-Code/1.0");
	const headers = requestHeaders(cfg, { "Content-Type": "application/json" });
	assert.equal(headers["Content-Type"], "application/json");
	assert.equal(headers["HTTP-Referer"], "https://x.test");
	assert.equal(Object.keys(headers).filter(name => name.toLowerCase() === "user-agent").length, 1, "User-Agent 只有一个");
	assert.equal(headers["user-agent"], "overridden", "额外请求头里写的最优先");
	assert.equal(headers.Authorization, "Bearer own");
	assert.equal(requestHeaders(custom({ UserAgent: "Claude-Code/1.0" }))["User-Agent"], "Claude-Code/1.0");
});

test("buildRequest（OpenAI Responses）：发到 /responses；instructions + input；图片是 input_image，助手的话是 output_text；store 固定为 false", () => {
	const cfg = custom({ Format: "responses" });
	const req = buildRequest(cfg, "系统", [text("你好"), said, withImage]);
	assert.equal(req.url, "https://r.test/v1/responses");
	assert.equal(req.headers.Authorization, "Bearer k1");
	assert.equal(req.headers["Content-Type"], "application/json");
	assert.deepEqual(JSON.parse(req.body), {
		model: "m1",
		stream: false,
		store: false,
		instructions: "系统",
		input: [
			{ role: "user", content: [{ type: "input_text", text: "你好" }] },
			{ role: "assistant", content: [{ type: "output_text", text: "嗨" }] },
			{
				role: "user",
				content: [
					{ type: "input_text", text: "这是什么" },
					{ type: "input_image", image_url: "data:image/jpeg;base64,QUJD" },
				],
			},
		],
	});
});

test("buildRequest（OpenAI Responses）：长度上限写成 max_output_tokens（不是 max_tokens）；工具是扁平的 function；填了完整的 /responses 地址原样用", () => {
	const cfg = custom({ Format: "responses", URL: "https://r.test/v1/responses" }, { MaxTokens: "300" });
	const req = buildRequest(cfg, "s", [text("画一只猫")], { tools: [IMAGE_TOOL] });
	assert.equal(req.url, "https://r.test/v1/responses");
	const body = JSON.parse(req.body);
	assert.equal(body.max_output_tokens, 300);
	assert.equal("max_tokens" in body, false);
	assert.deepEqual(body.tools, [{ type: "function", name: "generate_image", description: IMAGE_TOOL.description, parameters: IMAGE_TOOL.parameters }]);
});

test("buildRequest（Azure OpenAI）：地址是 {资源}/openai/deployments/{部署名}/chat/completions?api-version=…，认证用 api-key，请求体和 OpenAI 一样", () => {
	const cfg = custom({ Format: "azure", URL: "https://res.openai.azure.com", Model: "gpt4o-prod" });
	const req = buildRequest(cfg, "系统", [text("你好")]);
	assert.equal(req.url, "https://res.openai.azure.com/openai/deployments/gpt4o-prod/chat/completions?api-version=2024-10-21");
	assert.equal(req.headers["api-key"], "k1");
	assert.equal("Authorization" in req.headers, false);
	assert.deepEqual(JSON.parse(req.body), {
		model: "gpt4o-prod",
		stream: false,
		messages: [
			{ role: "system", content: "系统" },
			{ role: "user", content: "你好" },
		],
	});
	const versioned = custom({ Format: "azure", URL: "https://res.openai.azure.com/openai/deployments/x/chat/completions?api-version=2025-04-01-preview", Model: "gpt-4.1/x" });
	assert.equal(buildRequest(versioned, "s", [text("a")]).url, "https://res.openai.azure.com/openai/deployments/gpt-4.1%2Fx/chat/completions?api-version=2025-04-01-preview", "部署名里的特殊字符要转义，api-version 用地址里写的");
	const tokens = custom({ Format: "azure", URL: "https://res.openai.azure.com", Model: "o3", TokensField: "max_completion_tokens" }, { MaxTokens: "500" });
	assert.equal(JSON.parse(buildRequest(tokens, "s", [text("a")]).body).max_completion_tokens, 500);
});

test("buildRequest（Azure OpenAI）：配置里没有 api-version（手写的配置）时用默认版本", () => {
	const req = buildRequest({ format: "azure", baseURL: "https://res.openai.azure.com/", model: "d", key: "k" }, "s", [text("a")]);
	assert.equal(req.url, "https://res.openai.azure.com/openai/deployments/d/chat/completions?api-version=2024-10-21");
});

test("buildRequest（Claude 格式，自定义服务商）：发到 /messages，两种认证头都带；长度字段固定是 max_tokens", () => {
	const cfg = custom({ Format: "anthropic", TokensField: "max_completion_tokens" }, { MaxTokens: "200" });
	const req = buildRequest(cfg, "系统", [withImage]);
	assert.equal(req.url, "https://r.test/v1/messages");
	assert.equal(req.headers["x-api-key"], "k1");
	assert.equal(req.headers.Authorization, "Bearer k1");
	assert.equal(req.headers["anthropic-version"], "2023-06-01");
	const body = JSON.parse(req.body);
	assert.equal(body.max_tokens, 200);
	assert.equal("max_completion_tokens" in body, false);
	assert.deepEqual(body.messages[0].content[1], { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "QUJD" } });
});

test("额外请求体参数：合并进请求体，同名的以用户填的为准；OpenAI、Responses、Claude、Azure 四种格式都一样", () => {
	for (const format of ["openai", "responses", "anthropic", "azure"]) {
		const cfg = custom({ Format: format, Body: '{"enable_thinking": false, "stream": true, "temperature": 0.2}', ...(format === "azure" && { URL: "https://res.openai.azure.com" }) });
		const body = JSON.parse(buildRequest(cfg, "s", [text("a")]).body);
		assert.equal(body.enable_thinking, false, format);
		assert.equal(body.temperature, 0.2, format);
		assert.equal(body.model, "m1", format);
		if (format !== "anthropic") assert.equal(body.stream, true, `${format}：用户的写法盖过默认值`);
	}
	assert.equal("enable_thinking" in JSON.parse(buildRequest(custom(), "s", [text("a")]).body), false, "没填就什么都不加");
});

test("buildRequest：自定义服务商的 User-Agent 和额外请求头都进了请求头；内置服务商不受影响", () => {
	const cfg = custom({ UserAgent: "MyAgent/2", Headers: "X-Title: Siri LLM" });
	const req = buildRequest(cfg, "s", [text("a")]);
	assert.equal(req.headers["User-Agent"], "MyAgent/2");
	assert.equal(req.headers["X-Title"], "Siri LLM");
	const grok = buildRequest(resolveConfig({ GrokKey: "k" }), "s", [text("a")]);
	assert.equal(grok.headers["User-Agent"], USER_AGENT);
	assert.deepEqual(Object.keys(grok.headers).sort(), ["Accept", "Authorization", "Content-Type", "User-Agent"]);
});

test("apiRoot：整条接口地址（含 /responses）也能还原成前缀", () => {
	assert.equal(apiRoot("https://a.test/v1/responses"), "https://a.test/v1");
	assert.equal(apiRoot("https://a.test/v1/responses/"), "https://a.test/v1");
	assert.equal(apiRoot("https://a.test/v1/chat/completions"), "https://a.test/v1");
	assert.equal(apiRoot("https://a.test/v1/messages"), "https://a.test/v1");
	assert.equal(apiRoot("https://a.test/v1"), "https://a.test/v1");
});

const responsesBody = output => JSON.stringify({ id: "resp_1", object: "response", status: "completed", error: null, output });
const message = (...parts) => ({ type: "message", role: "assistant", content: parts });

test("parseResponse（OpenAI Responses）：取 message 里的 output_text；reasoning 条目不要；function_call 变成工具调用", () => {
	const body = responsesBody([
		{ type: "reasoning", id: "rs_1", summary: [{ type: "summary_text", text: "想了很久" }] },
		message({ type: "output_text", text: "你好，", annotations: [] }, { type: "output_text", text: "世界" }),
		{ type: "function_call", call_id: "call_1", name: "generate_image", arguments: '{"prompt":"a cat","caption":"一只猫"}' },
	]);
	assert.deepEqual(parseResponse(200, body), { text: "你好，世界", toolCalls: [{ name: "generate_image", arguments: { prompt: "a cat", caption: "一只猫" } }] });
});

test("parseResponse（OpenAI Responses）：content 是字符串、拒绝回答、只有 output_text 字段、没写完的（incomplete）都能处理", () => {
	assert.equal(parseResponse(200, responsesBody([{ type: "message", content: "直接是字符串" }])).text, "直接是字符串");
	assert.equal(parseResponse(200, responsesBody([message({ type: "refusal", refusal: "这个我不能回答" })])).text, "这个我不能回答");
	assert.equal(parseResponse(200, JSON.stringify({ output: [], output_text: "兜底的" })).text, "兜底的");
	assert.deepEqual(parseResponse(200, responsesBody([])), { text: "", toolCalls: [] });
	const partial = JSON.stringify({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [message({ type: "output_text", text: "写到一半" })] });
	assert.equal(parseResponse(200, partial).text, "写到一半");
	assert.deepEqual(parseResponse(200, responsesBody([{ type: "function_call", name: "f", arguments: "不是 JSON" }])).toolCalls, [{ name: "f", arguments: {} }]);
});

test("parseResponse（OpenAI Responses）：服务商报错（HTTP 错误、失败状态）都抛出中文信息", () => {
	assert.throws(() => parseResponse(401, JSON.stringify({ error: { message: "Incorrect API key" } })), error => error instanceof UpstreamError && error.status === 401 && /上游返回 401：Incorrect API key/.test(error.message));
	assert.throws(() => parseResponse(200, JSON.stringify({ status: "failed", error: { message: "模型不存在", code: "model_not_found" }, output: [] })), /上游报错：.*模型不存在/);
});

test("parseResponse（OpenAI Responses 的流式）：个别服务忽略 stream:false 仍返回 SSE，把 response.output_text.delta 拼起来；别的事件忽略；失败事件报错", () => {
	const events = [
		{ type: "response.created", response: { id: "r", output: [] } },
		{ type: "response.output_text.delta", delta: "你" },
		{ type: "response.output_text.delta", delta: "好" },
		{ type: "response.output_text.done", text: "你好" },
		{ type: "response.completed", response: { id: "r", output: [message({ type: "output_text", text: "你好" })] } },
	];
	const sse = `${events.map(item => `event: ${item.type}\ndata: ${JSON.stringify(item)}`).join("\n\n")}\n\n`;
	assert.deepEqual(parseResponse(200, sse), { text: "你好", toolCalls: [] });
	const failed = `event: response.failed\ndata: ${JSON.stringify({ type: "response.failed", response: { error: { message: "额度用完了" } } })}\n\n`;
	assert.throws(() => parseResponse(200, failed), /上游报错：.*额度用完了/);
});

test("stripThinking：只去掉回答开头的思考（think / thinking / thought / reasoning），连着几段、前后空白、大小写都照顾到", () => {
	assert.equal(stripThinking("<think>先想想</think>\n\n你好"), "你好");
	assert.equal(stripThinking("  \n<think>\n多行\n思考\n</think>  答案"), "答案");
	assert.equal(stripThinking("<think>一</think><think>二</think>\n结论"), "结论");
	assert.equal(stripThinking("<THINK>大写</THINK>答案"), "答案");
	assert.equal(stripThinking("<thinking>x</thinking>答案"), "答案");
	assert.equal(stripThinking("<thought>x</thought>答案"), "答案");
	assert.equal(stripThinking("<reasoning>x</reasoning>答案"), "答案");
	assert.equal(stripThinking("<think>只有思考</think>"), "", "整段都是思考，剩下空的");
	assert.equal(stripThinking(""), "");
});

test("stripThinking：不是开头的不动；开头的标签没收尾（被截断）也不动；标签对不上不动；正文里讲到标签的句子不动", () => {
	assert.equal(stripThinking("答案是 <think>这个标签</think> 用来写思考。"), "答案是 <think>这个标签</think> 用来写思考。");
	assert.equal(stripThinking("<think>想</think>正文<think>注解</think>"), "正文<think>注解</think>", "只去开头那一段，后面的不动");
	assert.equal(stripThinking("<think>想到一半就断了"), "<think>想到一半就断了");
	assert.equal(stripThinking("<think>一</thinking>答案"), "<think>一</thinking>答案");
	assert.equal(stripThinking("用 <think> 标签包住思考"), "用 <think> 标签包住思考");
	assert.equal(stripThinking("普通回答\n\n<think>后面才出现</think>"), "普通回答\n\n<think>后面才出现</think>");
	assert.equal(stripThinking("<thinker>不是思考标签</thinker>你好"), "<thinker>不是思考标签</thinker>你好");
});

test("parseResponse：三种格式、流式拼出来的回答，开头的思考都会去掉；reasoning_content 字段本来就不读", () => {
	const think = "<think>用户在打招呼</think>\n\n你好！";
	assert.equal(parseResponse(200, JSON.stringify({ choices: [{ message: { content: think, reasoning_content: "另一份思考" } }] })).text, "你好！");
	assert.equal(parseResponse(200, JSON.stringify({ choices: [{ message: { content: "只有答案", reasoning_content: "思考不会混进来" } }] })).text, "只有答案");
	assert.equal(parseResponse(200, JSON.stringify({ type: "message", content: [{ type: "thinking", thinking: "想" }, { type: "text", text: think }] })).text, "你好！");
	assert.equal(parseResponse(200, responsesBody([message({ type: "output_text", text: think })])).text, "你好！");
	const sse = ["<think>想", "</think>\n\n", "你好"].map(piece => `data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}`).join("\n\n");
	assert.equal(parseResponse(200, `${sse}\n\ndata: [DONE]\n\n`).text, "你好", "流式的是拼好以后再去掉，思考被分成几段也没关系");
});

test("imageRejected：400 / 415 / 422 且说到图片的才算；别的状态码、没说到图片的、不是上游错误都不算", () => {
	const err = (status, message) => new UpstreamError(message, status);
	for (const status of [400, 415, 422]) assert.equal(imageRejected(err(status, "上游返回：unknown variant `image_url`, expected `text`")), true, String(status));
	assert.equal(imageRejected(err(400, "This model does not support vision input")), true);
	assert.equal(imageRejected(err(400, "Invalid content type: multimodal inputs are not supported")), true);
	assert.equal(imageRejected(err(400, "该模型不支持图片输入")), true);
	assert.equal(imageRejected(err(400, "Invalid API key")), false);
	assert.equal(imageRejected(err(401, "image_url is invalid")), false);
	assert.equal(imageRejected(err(500, "image decode failed")), false);
	assert.equal(imageRejected(new UpstreamError("没有状态码的 image 错误")), false);
	assert.equal(imageRejected(new Error("image")), false);
	assert.equal(imageRejected("image"), false);
});

test("callModel（OpenAI Responses）：真的发到 /responses，带上额外请求头和请求体参数，回答里开头的思考去掉", async t => {
	const up = await startUpstream((_, res) => reply(res, JSON.parse(responsesBody([message({ type: "output_text", text: "<think>嗯</think>来自 Responses" })]))));
	t.after(() => up.close());
	surge.reset();
	const cfg = custom({ Format: "responses", URL: `${up.url}/v1`, Headers: "X-Title: Siri", Body: '{"reasoning": {"effort": "low"}}', UserAgent: "UA/9" });
	assert.deepEqual(await callModel(cfg, [text("你好")]), { text: "来自 Responses", toolCalls: [] });
	const [request] = up.requests;
	assert.equal(request.url, "/v1/responses");
	assert.equal(request.headers.authorization, "Bearer k1");
	assert.equal(request.headers["x-title"], "Siri");
	assert.equal(request.headers["user-agent"], "UA/9");
	assert.equal(request.body.store, false);
	assert.deepEqual(request.body.reasoning, { effort: "low" });
	assert.equal(request.body.input[0].content[0].text, "你好");
	assert.match(request.body.instructions, /^你是 iPhone 上 Siri 背后的智能助手/);
});

test("callModel（Azure OpenAI）：发到部署地址，带 api-version 和 api-key", async t => {
	const up = await startUpstream((_, res) => reply(res, { choices: [{ message: { content: "来自 Azure" } }] }));
	t.after(() => up.close());
	surge.reset();
	const cfg = custom({ Format: "azure", URL: up.url, Model: "dep1" });
	assert.equal((await callModel(cfg, [text("你好")])).text, "来自 Azure");
	assert.equal(up.requests[0].url, "/openai/deployments/dep1/chat/completions?api-version=2024-10-21");
	assert.equal(up.requests[0].headers["api-key"], "k1");
	assert.equal(up.requests[0].headers.authorization, undefined);
});
