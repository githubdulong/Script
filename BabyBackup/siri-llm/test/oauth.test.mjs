import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { resolveConfig, resolveImageConfig } from "../src/config.mjs";
import { IMAGE_TOOL } from "../src/image.mjs";
import { UpstreamError, buildRequest, callModel, parseResponse } from "../src/llm.mjs";
import { listModels } from "../src/models.mjs";
import { OAUTH, OAuthError, clearOAuth, completeOAuth, createVerifier, getAccessToken, importCredentials, oauthStatus, parseCredentials, pkceChallenge, randomUuid, readCredentials, refreshOAuth, sha256, startOAuth } from "../src/oauth.mjs";
import { reply, startUpstream } from "./helpers.mjs";

const hex = bytes => [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
const b64url = text => Buffer.from(text).toString("base64url");
/** 造一个只有载荷有意义的 JWT（不校验签名） */
const makeJwt = payload => `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify(payload))}.sig`;
const text = value => ({ role: "user", parts: [{ type: "text", text: value }] });
const assistant = value => ({ role: "assistant", parts: [{ type: "text", text: value }] });
const withImage = { role: "user", parts: [{ type: "text", text: "这是什么" }, { type: "image", mime: "image/jpeg", data: "QUJD" }] };
const saveOAuth = credentials => surge.store.set("SiriLLMOAuth", JSON.stringify(credentials));
const routeHost = (host, target) => url => url.replace(host, target);

test("PKCE：SHA-256 与 RFC 7636 的示例向量一致；verifier 是 64 个 URL 安全字符，两次不同", () => {
	assert.equal(hex(sha256(new TextEncoder().encode("abc"))), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
	assert.equal(hex(sha256(new TextEncoder().encode(""))), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
	assert.equal(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
	const first = createVerifier();
	const second = createVerifier();
	assert.match(first, /^[A-Za-z0-9_-]{64}$/);
	assert.notEqual(first, second);
	assert.equal(pkceChallenge(first).length, 43);
	assert.match(randomUuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

test("startOAuth：两家的授权地址、PKCE、state 和固定参数正确；流程存在本地，15 分钟后作废", async () => {
	surge.reset();
	const now = 1_800_000_000_000;
	const openai = startOAuth("openai", now);
	const url = new URL(openai.url);
	assert.equal(url.origin + url.pathname, "https://auth.openai.com/oauth/authorize");
	assert.equal(url.searchParams.get("response_type"), "code");
	assert.equal(url.searchParams.get("client_id"), OAUTH.openai.clientId);
	assert.equal(url.searchParams.get("redirect_uri"), "http://localhost:1455/auth/callback");
	assert.equal(url.searchParams.get("scope"), "openid profile email offline_access");
	assert.equal(url.searchParams.get("state"), openai.state);
	assert.equal(url.searchParams.get("code_challenge_method"), "S256");
	assert.equal(url.searchParams.get("id_token_add_organizations"), "true");
	assert.equal(url.searchParams.get("codex_cli_simplified_flow"), "true");
	assert.equal(url.searchParams.get("originator"), "codex_cli_rs");
	const pending = JSON.parse(surge.store.get("SiriLLMOAuthPending"));
	assert.equal(pending[openai.state].provider, "openai");
	assert.equal(pkceChallenge(pending[openai.state].verifier), url.searchParams.get("code_challenge"));

	const claude = startOAuth("claude", now);
	const claudeUrl = new URL(claude.url);
	assert.equal(claudeUrl.origin + claudeUrl.pathname, "https://claude.ai/oauth/authorize");
	assert.equal(claudeUrl.searchParams.get("client_id"), OAUTH.claude.clientId);
	assert.equal(claudeUrl.searchParams.get("redirect_uri"), "http://localhost:54545/callback");
	assert.equal(claudeUrl.searchParams.get("scope"), "org:create_api_key user:profile user:inference");
	assert.equal(claudeUrl.searchParams.get("code"), "true");
	assert.throws(() => startOAuth("grok", now), error => error instanceof OAuthError && /不支持订阅登录/.test(error.message));

	surge.reset();
	const old = startOAuth("openai", now);
	await assert.rejects(completeOAuth("openai", `http://localhost:1455/auth/callback?code=c&state=${old.state}`, { now: now + 16 * 60 * 1000 }), error => error instanceof OAuthError && /过期/.test(error.message));
});

test("completeOAuth：用授权码换令牌，保存令牌和账号编号；状态里只有尾号，没有令牌", async t => {
	const idToken = makeJwt({ "https://api.openai.com/auth": { chatgpt_account_id: "acct-1234" } });
	const up = await startUpstream((request, res) => {
		if (request.url === "/oauth/token") return reply(res, { access_token: "at-1", refresh_token: "rt-1", id_token: idToken, expires_in: 3600 });
		return reply(res, {}, 404);
	});
	t.after(() => up.close());
	surge.reset();
	surge.route = routeHost("https://auth.openai.com", up.url);
	const now = 1_800_000_000_000;
	const flow = startOAuth("openai", now);
	const verifier = JSON.parse(surge.store.get("SiriLLMOAuthPending"))[flow.state].verifier;
	const status = await completeOAuth("openai", `http://localhost:1455/auth/callback?code=CODE-1&state=${flow.state}`, { now: now + 1000 });
	assert.deepEqual(status, { loggedIn: true, accountHint: "acct…1234", expiresAt: now + 1000 + 3600 * 1000, expired: false, canRefresh: true });
	assert.ok(!JSON.stringify(status).includes("at-1") && !JSON.stringify(status).includes("rt-1"), "状态里不能有令牌");
	const request = up.requests[0];
	assert.equal(request.url, "/oauth/token");
	assert.equal(request.method, "POST");
	assert.equal(request.headers["content-type"], "application/json");
	assert.deepEqual(request.body, { grant_type: "authorization_code", code: "CODE-1", client_id: OAUTH.openai.clientId, redirect_uri: "http://localhost:1455/auth/callback", code_verifier: verifier });
	const saved = readCredentials("openai");
	assert.equal(saved.access_token, "at-1");
	assert.equal(saved.refresh_token, "rt-1");
	assert.equal(saved.account_id, "acct-1234");
	assert.equal(saved.expires_at, now + 1000 + 3600 * 1000);
	assert.equal(surge.store.has("SiriLLMOAuthPending"), false, "流程用完了就删掉");
});

test("completeOAuth：Claude 换令牌时带上 state；回调里的错误、缺 code、state 不对、上游报错都说清楚原因", async t => {
	const up = await startUpstream((request, res) => {
		if (request.url === "/v1/oauth/token") {
			if (request.body.code === "BAD") return reply(res, { error: "invalid_grant", error_description: "code 已失效" }, 400);
			return reply(res, { access_token: "claude-at", refresh_token: "claude-rt", expires_in: 7200 });
		}
		return reply(res, {}, 404);
	});
	t.after(() => up.close());
	surge.reset();
	surge.route = routeHost("https://console.anthropic.com", up.url);
	const now = 1_800_000_000_000;
	const flow = startOAuth("claude", now);
	const verifier = JSON.parse(surge.store.get("SiriLLMOAuthPending"))[flow.state].verifier;
	const status = await completeOAuth("claude", `http://localhost:54545/callback?code=CODE-C&state=${flow.state}`, { now });
	assert.deepEqual(status, { loggedIn: true, expiresAt: now + 7200 * 1000, expired: false, canRefresh: true });
	assert.deepEqual(up.requests[0].body, { grant_type: "authorization_code", code: "CODE-C", client_id: OAUTH.claude.clientId, redirect_uri: "http://localhost:54545/callback", code_verifier: verifier, state: flow.state });

	const next = startOAuth("claude", now);
	await assert.rejects(completeOAuth("claude", `http://localhost:54545/callback?code=BAD&state=${next.state}`, { now }), error => error instanceof OAuthError && error.status === 400 && /invalid_grant/.test(error.message) && /code 已失效/.test(error.message));
	await assert.rejects(completeOAuth("claude", "", { now }), /完整地址/);
	await assert.rejects(completeOAuth("claude", "http://localhost:54545/callback?error=access_denied&error_description=用户取消", { now }), /用户取消/);
	await assert.rejects(completeOAuth("claude", "http://localhost:54545/callback?state=x", { now }), /授权码/);
	await assert.rejects(completeOAuth("claude", "http://localhost:54545/callback?code=x&state=wrong", { now }), /过期|不是从当前面板发起/);
	await assert.rejects(completeOAuth("openai", "http://localhost:1455/auth/callback?code=x&state=wrong", { now }), /过期|不是从当前面板发起/);
});

test("getAccessToken：有效的直接用；快过期或强制时刷新并保存轮换后的 refresh token；没登录、过期且不能刷新时说明原因", async t => {
	const now = 1_800_000_000_000;
	const up = await startUpstream((request, res) => {
		if (request.url === "/oauth/token") return reply(res, { access_token: "new-at", refresh_token: "new-rt", expires_in: 3600 });
		return reply(res, {}, 404);
	});
	t.after(() => up.close());
	surge.reset();
	surge.route = routeHost("https://auth.openai.com", up.url);
	saveOAuth({ openai: { access_token: "old-at", refresh_token: "old-rt", expires_at: now + 10 * 60 * 1000, account_id: "acct-1" } });
	assert.deepEqual(await getAccessToken("openai", { now }), { accessToken: "old-at", accountId: "acct-1" });
	assert.equal(surge.calls.length, 0, "没过期不发请求");
	const refreshed = await getAccessToken("openai", { now: now + 9 * 60 * 1000 + 30 * 1000 });
	assert.deepEqual(refreshed, { accessToken: "new-at", accountId: "acct-1" });
	assert.deepEqual(up.requests[0].body, { grant_type: "refresh_token", refresh_token: "old-rt", client_id: OAUTH.openai.clientId, scope: "openid profile email" });
	const saved = readCredentials("openai");
	assert.equal(saved.access_token, "new-at");
	assert.equal(saved.refresh_token, "new-rt");
	assert.equal(saved.account_id, "acct-1");
	assert.equal(saved.expires_at, now + 9 * 60 * 1000 + 30 * 1000 + 3600 * 1000);

	const forced = await getAccessToken("openai", { force: true, now });
	assert.equal(forced.accessToken, "new-at");
	assert.equal(up.requests[1].body.refresh_token, "new-rt");

	surge.reset();
	saveOAuth({ openai: { access_token: "stale", expires_at: now - 1 } });
	await assert.rejects(getAccessToken("openai", { now }), error => error instanceof OAuthError && /登录已过期/.test(error.message));
	surge.reset();
	await assert.rejects(getAccessToken("openai", { now }), error => error instanceof OAuthError && /还没有登录 ChatGPT 订阅账号/.test(error.message));
});

test("refreshOAuth：刷新时别的请求已经轮换了令牌（旧 refresh token 被拒），改用存下来的新令牌", async t => {
	const now = 1_800_000_000_000;
	const up = await startUpstream((request, res) => {
		// 模拟另一个并发请求先刷新成功并写回了存储
		surge.store.set("SiriLLMOAuth", JSON.stringify({ openai: { access_token: "other-at", refresh_token: "other-rt", expires_at: now + 3600 * 1000, account_id: "acct-1" } }));
		return reply(res, { error: "invalid_grant" }, 400);
	});
	t.after(() => up.close());
	surge.reset();
	surge.route = routeHost("https://auth.openai.com", up.url);
	saveOAuth({ openai: { access_token: "old-at", refresh_token: "old-rt", expires_at: now + 10 * 60 * 1000, account_id: "acct-1" } });
	assert.deepEqual(await refreshOAuth("openai", { now }), { accessToken: "other-at", accountId: "acct-1" });
});

test("importCredentials：支持 Codex auth.json、Claude 凭据文件和普通写法；没有令牌或不是 JSON 时拒绝", () => {
	surge.reset();
	const now = 1_800_000_000_000;
	const accessJwt = makeJwt({ exp: Math.floor((now + 1800 * 1000) / 1000) });
	const idToken = makeJwt({ "https://api.openai.com/auth": { chatgpt_account_id: "acct-json" } });
	const codex = importCredentials("openai", JSON.stringify({ tokens: { access_token: accessJwt, refresh_token: "rt-json", id_token: idToken } }), { now });
	assert.equal(codex.loggedIn, true);
	assert.equal(codex.accountHint, "acct…json");
	assert.equal(readCredentials("openai").account_id, "acct-json");
	assert.equal(readCredentials("openai").expires_at, now + 1800 * 1000);

	const claude = importCredentials("claude", JSON.stringify({ claudeAiOauth: { accessToken: "c-at", refreshToken: "c-rt", expiresAt: now + 7200 * 1000 } }), { now });
	assert.deepEqual(claude, { loggedIn: true, expiresAt: now + 7200 * 1000, expired: false, canRefresh: true });
	assert.equal(readCredentials("claude").access_token, "c-at");

	const flat = importCredentials("claude", JSON.stringify({ access_token: "flat-at", refresh_token: "flat-rt", expires_at: Math.floor(now / 1000) }), { now });
	assert.equal(flat.expired, true, "秒级的到期时间也能认");

	assert.throws(() => parseCredentials("openai", "not json"), /不是 JSON/);
	assert.throws(() => parseCredentials("openai", JSON.stringify({ hello: 1 })), /没有 access_token 或 refresh_token/);
	assert.throws(() => parseCredentials("openai", "[]"), /JSON 对象/);
});

test("clearOAuth：清掉这一家的令牌和未完成的登录流程，不影响另一家", () => {
	surge.reset();
	saveOAuth({ openai: { access_token: "a", refresh_token: "r", expires_at: Date.now() + 3600_000 }, claude: { access_token: "c", refresh_token: "d" } });
	startOAuth("openai");
	startOAuth("claude");
	clearOAuth("openai");
	assert.equal(readCredentials("openai"), null);
	assert.equal(readCredentials("claude").access_token, "c");
	const pending = JSON.parse(surge.store.get("SiriLLMOAuthPending"));
	assert.deepEqual(Object.values(pending).map(flow => flow.provider), ["claude"]);
	assert.equal(oauthStatus("openai").loggedIn, false);
});

test("resolveConfig：订阅登录不需要密钥，OpenAI 走 Codex 接口、Claude 走 Messages 接口；登录方式填错会说明", () => {
	const openai = resolveConfig({ Provider: "openai", OpenAIAuth: "oauth" });
	assert.equal(openai.ok, true);
	assert.deepEqual([openai.format, openai.baseURL, openai.key, openai.model, openai.auth, openai.oauthProvider], ["codex", "https://chatgpt.com/backend-api/codex", "", "gpt-6-codex", "oauth", "openai"]);
	assert.equal(openai.vision, true);
	assert.equal(resolveConfig({ Provider: "openai", OpenAIAuth: "oauth", OpenAIOAuthModel: "my-codex" }).model, "my-codex");
	assert.match(resolveConfig({ Provider: "openai", OpenAIAuth: "magic" }).error, /登录方式（OpenAIAuth）只能填 apikey 或 oauth/);
	assert.equal(resolveConfig({ Provider: "openai", OpenAIAuth: "oauth", OpenAIOAuthModel: "   " }).model, "gpt-6-codex", "订阅模型名留空用默认值");

	const claude = resolveConfig({ Provider: "claude", ClaudeAuth: "oauth", ClaudeOAuthModel: "claude-opus-5-5" });
	assert.deepEqual([claude.ok, claude.format, claude.baseURL, claude.key, claude.model, claude.auth, claude.oauthProvider], [true, "anthropic", "https://api.anthropic.com/v1", "", "claude-opus-5-5", "oauth", "claude"]);

	// 默认还是 API 密钥，行为不变
	const api = resolveConfig({ Provider: "openai", OpenAIKey: "sk-1" });
	assert.deepEqual([api.ok, api.auth, api.format, api.baseURL, api.model, api.key], [true, "apikey", "openai", "https://api.openai.com/v1", "gpt-6-luna", "sk-1"]);
	assert.match(resolveConfig({ Provider: "claude" }).error, /Claude 的密钥（ClaudeKey）没填/);

	// 画图仍要 API 密钥，订阅登录帮不上忙
	const image = resolveImageConfig({ Provider: "openai", OpenAIAuth: "oauth", ImageProvider: "openai" });
	assert.equal(image.ok, false);
	assert.match(image.error, /OpenAIKey.*订阅登录只用于对话，画图要填 API 密钥/);
});

test("buildRequest（Codex 订阅格式）：发到 /responses，带 OAuth 认证头和会话头；请求体是流式 Responses，工具是扁平 function", () => {
	const cfg = { ...resolveConfig({ Provider: "openai", OpenAIAuth: "oauth", OpenAIOAuthModel: "gpt-6-codex" }), accessToken: "at-1", accountId: "acct-1", sessionId: "11111111-2222-3333-4444-555555555555" };
	const request = buildRequest(cfg, "系统", [text("你好"), assistant("嗨"), withImage], { tools: [IMAGE_TOOL] });
	assert.equal(request.url, "https://chatgpt.com/backend-api/codex/responses");
	assert.equal(request.headers.Authorization, "Bearer at-1");
	assert.equal(request.headers["chatgpt-account-id"], "acct-1");
	assert.equal(request.headers["OpenAI-Beta"], "responses=experimental");
	assert.equal(request.headers.originator, "codex_cli_rs");
	assert.equal(request.headers.session_id, "11111111-2222-3333-4444-555555555555");
	assert.equal(request.headers.Accept, "text/event-stream");
	assert.equal(request.headers["User-Agent"], "codex_cli_rs/0.0.0 (SiriLLM)");
	const body = JSON.parse(request.body);
	assert.deepEqual([body.model, body.stream, body.store, body.instructions, body.tool_choice, body.parallel_tool_calls], ["gpt-6-codex", true, false, "系统", "auto", false]);
	assert.deepEqual(body.reasoning, { effort: "medium" });
	assert.equal(body.input[0].type, "message");
	assert.deepEqual(body.input[0].content, [{ type: "input_text", text: "你好" }]);
	assert.deepEqual(body.input[1].content, [{ type: "output_text", text: "嗨" }]);
	assert.deepEqual(body.input[2].content[1], { type: "input_image", image_url: "data:image/jpeg;base64,QUJD" });
	assert.deepEqual(body.tools, [{ type: "function", name: "generate_image", description: IMAGE_TOOL.description, parameters: IMAGE_TOOL.parameters }]);
});

test("buildRequest（Claude 订阅格式）：只带 Bearer 和 OAuth beta 头，不带 x-api-key；请求体照常是 Messages", () => {
	const cfg = { ...resolveConfig({ Provider: "claude", ClaudeAuth: "oauth" }), accessToken: "claude-at" };
	const request = buildRequest(cfg, "系统", [text("你好")]);
	assert.equal(request.url, "https://api.anthropic.com/v1/messages");
	assert.equal(request.headers.Authorization, "Bearer claude-at");
	assert.equal(request.headers["anthropic-version"], "2023-06-01");
	assert.equal(request.headers["anthropic-beta"], "oauth-2025-04-20");
	assert.ok(!("x-api-key" in request.headers), "订阅登录不能带 x-api-key");
	assert.equal(request.headers["User-Agent"], "claude-cli/2.0.0 (external, cli)");
	const body = JSON.parse(request.body);
	assert.equal(body.model, "claude-sonnet-5-5");
	assert.equal(body.max_tokens, 16000);
	assert.deepEqual(body.messages, [{ role: "user", content: [{ type: "text", text: "你好" }] }]);
});

test("parseResponse（SSE）：Responses 流式的文字增量、function_call 事件、response.completed 兜底和去重", () => {
	const events = [
		{ type: "response.created", response: { id: "r", output: [] } },
		{ type: "response.output_text.delta", delta: "画" },
		{ type: "response.output_text.delta", delta: "好了" },
		{ type: "response.output_item.done", item: { type: "function_call", call_id: "call_1", name: "generate_image", arguments: '{"prompt":"a cat","caption":"一只猫"}' } },
		{ type: "response.completed", response: { id: "r", output: [{ type: "message", content: [{ type: "output_text", text: "画好了" }] }, { type: "function_call", call_id: "call_1", name: "generate_image", arguments: '{"prompt":"a cat","caption":"一只猫"}' }] } },
	];
	const sse = `${events.map(item => `event: ${item.type}\ndata: ${JSON.stringify(item)}`).join("\n\n")}\n\n`;
	assert.deepEqual(parseResponse(200, sse), { text: "画好了", toolCalls: [{ name: "generate_image", arguments: { prompt: "a cat", caption: "一只猫" } }] });

	const onlyDone = `event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: { output: [{ type: "message", content: [{ type: "output_text", text: "只发了 completed" }] }] } })}\n\n`;
	assert.deepEqual(parseResponse(200, onlyDone), { text: "只发了 completed", toolCalls: [] });

	const failed = `event: response.failed\ndata: ${JSON.stringify({ type: "response.failed", response: { error: { message: "订阅额度用完了" } } })}\n\n`;
	assert.throws(() => parseResponse(200, failed), error => error instanceof UpstreamError && /订阅额度用完了/.test(error.message));
});

test("callModel（ChatGPT 订阅）：真实走 Codex 接口，带 OAuth 头；SSE 回答和工具调用都能解析", async t => {
	const sse = [
		{ type: "response.output_text.delta", delta: "来自订阅的" },
		{ type: "response.output_text.delta", delta: "回答" },
		{ type: "response.output_item.done", item: { type: "function_call", call_id: "c1", name: "generate_image", arguments: '{"prompt":"a penguin","caption":"一只企鹅"}' } },
		{ type: "response.completed", response: { id: "r", output: [] } },
	].map(item => `event: ${item.type}\ndata: ${JSON.stringify(item)}`).join("\n\n");
	const up = await startUpstream((request, res) => {
		res.writeHead(200, { "content-type": "text/event-stream" });
		res.end(`${sse}\n\n`);
	});
	t.after(() => up.close());
	surge.reset();
	surge.route = routeHost("https://chatgpt.com", up.url);
	saveOAuth({ openai: { access_token: "at-1", refresh_token: "rt-1", expires_at: Date.now() + 3600 * 1000, account_id: "acct-1" } });
	const cfg = resolveConfig({ Provider: "openai", OpenAIAuth: "oauth", OpenAIOAuthModel: "gpt-6-codex" });
	const result = await callModel(cfg, [text("画一只企鹅")], { tools: [IMAGE_TOOL], now: new Date("2026-12-16T00:35:00+08:00") });
	assert.equal(result.text, "来自订阅的回答");
	assert.deepEqual(result.toolCalls, [{ name: "generate_image", arguments: { prompt: "a penguin", caption: "一只企鹅" } }]);
	const request = up.requests[0];
	assert.equal(request.url, "/backend-api/codex/responses");
	assert.equal(request.headers.authorization, "Bearer at-1");
	assert.equal(request.headers["chatgpt-account-id"], "acct-1");
	assert.equal(request.headers["openai-beta"], "responses=experimental");
	assert.equal(request.headers.originator, "codex_cli_rs");
	assert.match(request.headers.session_id, /^[0-9a-f-]{36}$/);
	assert.equal(request.body.stream, true);
	assert.equal(request.body.store, false);
	assert.ok(request.body.instructions.startsWith("你是 iPhone 上 Siri 背后的智能助手"));
	assert.match(request.body.instructions, /当前时间：2026年12月16日/);
	assert.deepEqual(request.body.tools[0].name, "generate_image");
});

test("callModel（Claude 订阅）：带 Bearer 与 beta 头、不带 x-api-key；解析普通 JSON 回答", async t => {
	const up = await startUpstream((request, res) => reply(res, { content: [{ type: "text", text: "来自 Claude 订阅" }] }));
	t.after(() => up.close());
	surge.reset();
	surge.route = routeHost("https://api.anthropic.com", up.url);
	saveOAuth({ claude: { access_token: "claude-at", refresh_token: "claude-rt", expires_at: Date.now() + 3600 * 1000 } });
	const cfg = resolveConfig({ Provider: "claude", ClaudeAuth: "oauth" });
	const result = await callModel(cfg, [text("你好")]);
	assert.equal(result.text, "来自 Claude 订阅");
	const request = up.requests[0];
	assert.equal(request.url, "/v1/messages");
	assert.equal(request.headers.authorization, "Bearer claude-at");
	assert.equal(request.headers["anthropic-beta"], "oauth-2025-04-20");
	assert.equal(request.headers["x-api-key"], undefined);
	assert.equal(request.body.model, "claude-sonnet-5-5");
});

test("callModel（订阅）：401 时刷新令牌再重试一次；快过期时先用 refresh token 续期", async t => {
	const sse = `event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", delta: "重试成功" })}\n\nevent: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: { output: [] } })}\n\n`;
	const up = await startUpstream((request, res) => {
		if (request.url === "/oauth/token") return reply(res, { access_token: "fresh-at", refresh_token: "fresh-rt", expires_in: 3600 });
		if (request.headers.authorization === "Bearer stale-at") return reply(res, { error: { message: "token expired" } }, 401);
		res.writeHead(200, { "content-type": "text/event-stream" });
		res.end(sse);
	});
	t.after(() => up.close());
	surge.reset();
	surge.route = url => url.replace("https://chatgpt.com", up.url).replace("https://auth.openai.com", up.url);
	saveOAuth({ openai: { access_token: "stale-at", refresh_token: "rt-1", expires_at: Date.now() + 3600 * 1000, account_id: "acct-1" } });
	const cfg = resolveConfig({ Provider: "openai", OpenAIAuth: "oauth" });
	const result = await callModel(cfg, [text("你好")]);
	assert.equal(result.text, "重试成功");
	assert.deepEqual(up.requests.map(request => request.url), ["/backend-api/codex/responses", "/oauth/token", "/backend-api/codex/responses"]);
	assert.equal(up.requests[1].body.grant_type, "refresh_token");
	assert.equal(up.requests[1].body.refresh_token, "rt-1");
	assert.equal(up.requests[2].headers.authorization, "Bearer fresh-at");
	assert.equal(readCredentials("openai").access_token, "fresh-at");
});

test("callModel（订阅）：没登录时给出能看懂的说明；订阅登录不支持列出模型", async () => {
	surge.reset();
	const cfg = resolveConfig({ Provider: "openai", OpenAIAuth: "oauth" });
	await assert.rejects(callModel(cfg, [text("你好")]), error => error instanceof UpstreamError && /还没有登录 ChatGPT 订阅账号，请到设置面板的「模型」页登录/.test(error.message));
	await assert.rejects(listModels(cfg), error => error instanceof UpstreamError && /订阅登录不支持列出模型/.test(error.message));
});
