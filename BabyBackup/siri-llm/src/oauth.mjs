import { base64ToBytes, bytesToBase64 } from "./bytes.mjs";
import { fetch, Storage } from "./deps.mjs";
import { randomToken } from "./web-auth.mjs";

/**
 * 订阅登录（OAuth）：用 ChatGPT、Claude 网页账号的订阅授权，代替开发者平台的 API 密钥。
 *
 * 流程和官方命令行工具（Codex、Claude Code）的登录流程一致：授权码 + PKCE。
 * 脚本跑在手机上，没法监听 localhost 的回调地址，所以授权后浏览器跳到 localhost 会打不开，
 * 由用户把地址栏里的完整地址复制回设置面板，再由面板脚本用授权码换令牌。
 *
 * 令牌单独存在 SiriLLMOAuth（不放进设置里），恢复为模块参数不会清掉登录状态；
 * 面板只拿得到「有没有登录、账号尾号、到期时间」，拿不到令牌本身。
 */

/** 订阅登录的凭据存在这里：{ openai: {...}, claude: {...} } */
const CREDENTIALS_KEY = "SiriLLMOAuth";
/** 还没完成的登录流程：state → { provider, verifier, redirectURI, createdAt } */
const PENDING_KEY = "SiriLLMOAuthPending";
/** 一次登录最多等多久（毫秒） */
const PENDING_TTL = 15 * 60 * 1000;
const MAX_PENDING = 5;
/** access token 到期前这么多毫秒就提前刷新 */
const EXPIRY_SKEW = 60 * 1000;
/** 换令牌、刷新令牌的请求最多等多少秒 */
const TOKEN_TIMEOUT = 15;

/** 订阅登录相关的错误。message 可以直接给用户看，status 是登录服务返回的 HTTP 状态码（网络错误没有） */
export class OAuthError extends Error {
	constructor(message, status) {
		super(message);
		this.name = "OAuthError";
		this.status = status;
	}
}

/** Claude 订阅登录的 OAuth 令牌必须带的 beta 头 */
export const CLAUDE_OAUTH_BETA = "oauth-2025-04-20";

/**
 * 支持订阅登录的两家。OAuth 地址、客户端编号和回调地址照官方命令行工具（Codex、Claude Code）的登录流程写，
 * 接口地址是它们登录后实际请求的地址。服务商改了流程时改这里。
 *
 * - model：订阅登录时默认用的模型名，只是参考，面板里可以改（OpenAIOAuthModel / ClaudeOAuthModel）
 * - authorizeParams：授权地址里固定多带的参数
 * - exchangeState：换令牌时要不要把 state 也带上（Claude 的流程带，OpenAI 的不带）
 * - refreshScope：刷新令牌时带的 scope（没有就不带）
 */
export const OAUTH = {
	openai: {
		label: "ChatGPT",
		arg: "OpenAI",
		model: "gpt-6-codex",
		authorizeURL: "https://auth.openai.com/oauth/authorize",
		tokenURL: "https://auth.openai.com/oauth/token",
		clientId: "app_EMoamEEZ73f0CkXaXp7hrann",
		redirectURI: "http://localhost:1455/auth/callback",
		scope: "openid profile email offline_access",
		authorizeParams: { id_token_add_organizations: "true", codex_cli_simplified_flow: "true", originator: "codex_cli_rs" },
		refreshScope: "openid profile email",
		exchangeState: false,
		apiBaseURL: "https://chatgpt.com/backend-api/codex",
		apiFormat: "codex",
		userAgent: "codex_cli_rs/0.0.0 (SiriLLM)",
	},
	claude: {
		label: "Claude",
		arg: "Claude",
		model: "claude-sonnet-5-5",
		authorizeURL: "https://claude.ai/oauth/authorize",
		tokenURL: "https://console.anthropic.com/v1/oauth/token",
		clientId: "9d1c250a-e61b-44d9-88ed-5944d1962f5e",
		redirectURI: "http://localhost:54545/callback",
		scope: "org:create_api_key user:profile user:inference",
		authorizeParams: { code: "true" },
		refreshScope: "",
		exchangeState: true,
		apiBaseURL: "https://api.anthropic.com/v1",
		apiFormat: "anthropic",
		userAgent: "claude-cli/2.0.0 (external, cli)",
	},
};

/** 支持订阅登录的服务商编号（和 PROVIDERS 的键一致） */
export const OAUTH_PROVIDER_IDS = Object.freeze(Object.keys(OAUTH));

/**
 * 这个服务商支不支持订阅登录。
 * @param {string} id 服务商编号
 * @returns {boolean} 支持返回 true
 */
export const isOAuthProvider = id => Object.hasOwn(OAUTH, id);

// ---------- PKCE（S256）与随机数 ----------

/** SHA-256 的 64 个轮常数 */
const SHA256_K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (value, bits) => ((value >>> bits) | (value << (32 - bits))) >>> 0;

/**
 * SHA-256（纯 JS，不依赖 crypto.subtle，代理工具的脚本环境里也能用）。
 * @param {Uint8Array} input 原始字节
 * @returns {Uint8Array} 32 字节摘要
 */
export function sha256(input) {
	const data = input instanceof Uint8Array ? input : Uint8Array.from(input);
	const bitLength = data.length * 8;
	const padded = new Uint8Array(((data.length + 9 + 63) >> 6) << 6);
	padded.set(data);
	padded[data.length] = 0x80;
	const view = new DataView(padded.buffer);
	view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000));
	view.setUint32(padded.length - 4, bitLength >>> 0);
	const hash = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
	const words = new Uint32Array(64);
	for (let offset = 0; offset < padded.length; offset += 64) {
		for (let i = 0; i < 16; i++) words[i] = view.getUint32(offset + i * 4);
		for (let i = 16; i < 64; i++) {
			const s0 = rotr(words[i - 15], 7) ^ rotr(words[i - 15], 18) ^ (words[i - 15] >>> 3);
			const s1 = rotr(words[i - 2], 17) ^ rotr(words[i - 2], 19) ^ (words[i - 2] >>> 10);
			words[i] = (words[i - 16] + s0 + words[i - 7] + s1) >>> 0;
		}
		let [a, b, c, d, e, f, g, h] = hash;
		for (let i = 0; i < 64; i++) {
			const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
			const ch = (e & f) ^ (~e & g);
			const temp1 = (h + s1 + ch + SHA256_K[i] + words[i]) >>> 0;
			const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
			const maj = (a & b) ^ (a & c) ^ (b & c);
			const temp2 = (s0 + maj) >>> 0;
			h = g;
			g = f;
			f = e;
			e = (d + temp1) >>> 0;
			d = c;
			c = b;
			b = a;
			a = (temp1 + temp2) >>> 0;
		}
		hash[0] = (hash[0] + a) >>> 0;
		hash[1] = (hash[1] + b) >>> 0;
		hash[2] = (hash[2] + c) >>> 0;
		hash[3] = (hash[3] + d) >>> 0;
		hash[4] = (hash[4] + e) >>> 0;
		hash[5] = (hash[5] + f) >>> 0;
		hash[6] = (hash[6] + g) >>> 0;
		hash[7] = (hash[7] + h) >>> 0;
	}
	const out = new Uint8Array(32);
	const outView = new DataView(out.buffer);
	for (let i = 0; i < 8; i++) outView.setUint32(i * 4, hash[i]);
	return out;
}

/** 随机字节：优先用系统的安全随机数，没有时退回 Math.random */
function randomBytes(length) {
	const data = new Uint8Array(length);
	const source = globalThis.crypto;
	if (typeof source?.getRandomValues === "function") source.getRandomValues(data);
	else for (let i = 0; i < length; i++) data[i] = Math.floor(Math.random() * 256);
	return data;
}

/** 字节 → 不带补位的 URL 安全 base64 */
const base64url = bytes => bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * 生成 PKCE 的 code_verifier（64 个 URL 安全字符）。
 * @returns {string} code_verifier
 */
export const createVerifier = () => base64url(randomBytes(48));

/**
 * 生成 PKCE 的 code_challenge：BASE64URL(SHA-256(verifier))。
 * @param {string} verifier code_verifier（ASCII）
 * @returns {string} code_challenge
 */
export function pkceChallenge(verifier) {
	const bytes = new Uint8Array(verifier.length);
	for (let i = 0; i < verifier.length; i++) bytes[i] = verifier.charCodeAt(i) & 0xff;
	return base64url(sha256(bytes));
}

/**
 * 随机 UUID，用作 ChatGPT 订阅接口的 session_id。
 * @returns {string} 形如 8-4-4-4-12 的小写十六进制
 */
export function randomUuid() {
	const hex = randomToken(16);
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ---------- 本地存储 ----------

/** 读出全部订阅登录凭据（不检查内容） */
function readAllCredentials() {
	const saved = Storage.getItem(CREDENTIALS_KEY, {});
	return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}

/**
 * 读出某一家保存的凭据（含令牌，只在脚本内部用，不要发给面板）。
 * @param {string} provider 服务商编号
 * @returns {object|null} 凭据；没登录过是 null
 */
export function readCredentials(provider) {
	const credentials = readAllCredentials()[provider];
	return credentials && typeof credentials === "object" && !Array.isArray(credentials) ? credentials : null;
}

function writeCredentials(provider, credentials) {
	const all = readAllCredentials();
	all[provider] = credentials;
	Storage.setItem(CREDENTIALS_KEY, all);
}

/**
 * 退出登录：清掉这一家保存的令牌，以及还没完成的登录流程。
 * @param {string} provider 服务商编号
 */
export function clearOAuth(provider) {
	const all = readAllCredentials();
	if (Object.hasOwn(all, provider)) {
		delete all[provider];
		if (Object.keys(all).length > 0) Storage.setItem(CREDENTIALS_KEY, all);
		else Storage.removeItem(CREDENTIALS_KEY);
	}
	const pending = readPending(Date.now());
	let changed = false;
	for (const [state, flow] of Object.entries(pending)) {
		if (flow?.provider === provider) {
			delete pending[state];
			changed = true;
		}
	}
	if (changed) writePending(pending);
}

/**
 * 给面板和日志看的登录状态：只有「有没有登录、账号尾号、到期时间」，没有令牌本身。
 * @param {string} provider 服务商编号
 * @param {number} [now] 当前时间（毫秒时间戳），测试时可以传入
 * @returns {{loggedIn:boolean,accountHint?:string,expiresAt?:number,expired?:boolean,canRefresh?:boolean}} 登录状态
 */
export function oauthStatus(provider, now = Date.now()) {
	const credentials = readCredentials(provider);
	if (!credentials || !(credentials.access_token || credentials.refresh_token)) return { loggedIn: false };
	const account = credentials.account_id ? String(credentials.account_id) : "";
	const expiresAt = Number(credentials.expires_at) || 0;
	return {
		loggedIn: true,
		...(account && { accountHint: account.length > 8 ? `${account.slice(0, 4)}…${account.slice(-4)}` : account }),
		...(expiresAt > 0 && { expiresAt }),
		expired: expiresAt > 0 && expiresAt <= now,
		canRefresh: Boolean(credentials.refresh_token),
	};
}

/** 读出还没完成的登录流程，顺手清掉过期的 */
function readPending(now) {
	const saved = Storage.getItem(PENDING_KEY, {});
	const pending = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
	for (const [state, flow] of Object.entries(pending)) {
		if (!flow || typeof flow !== "object" || typeof flow.createdAt !== "number" || now < flow.createdAt || now - flow.createdAt > PENDING_TTL) delete pending[state];
	}
	return pending;
}

function writePending(pending) {
	if (Object.keys(pending).length > 0) Storage.setItem(PENDING_KEY, pending);
	else Storage.removeItem(PENDING_KEY);
}

// ---------- 开始登录、换令牌 ----------

/**
 * 开始一次订阅登录：生成 PKCE 和 state，存下这次流程，返回要打开的授权地址。
 * @param {string} provider 服务商编号
 * @param {number} [now] 当前时间（毫秒时间戳），测试时可以传入
 * @returns {{provider:string,url:string,state:string,redirectURI:string}} 授权地址与回调地址
 */
export function startOAuth(provider, now = Date.now()) {
	const preset = OAUTH[provider];
	if (!preset) throw new OAuthError("这个服务商不支持订阅登录。");
	const verifier = createVerifier();
	const state = randomToken(16);
	const pending = readPending(now);
	// 最多留最近 MAX_PENDING 个流程（包括这次新加的）
	const kept = Object.entries(pending)
		.sort((a, b) => b[1].createdAt - a[1].createdAt)
		.slice(0, MAX_PENDING - 1);
	const next = Object.fromEntries(kept);
	next[state] = { provider, verifier, redirectURI: preset.redirectURI, createdAt: now };
	writePending(next);
	const query = [
		["response_type", "code"],
		["client_id", preset.clientId],
		["redirect_uri", preset.redirectURI],
		["scope", preset.scope],
		["state", state],
		["code_challenge", pkceChallenge(verifier)],
		["code_challenge_method", "S256"],
		...Object.entries(preset.authorizeParams ?? {}),
	]
		.map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
		.join("&");
	return { provider, url: `${preset.authorizeURL}?${query}`, state, redirectURI: preset.redirectURI };
}

/** 从回调地址（或只粘贴的查询串）里取授权码和 state；出错时抛 OAuthError */
function parseCallback(input) {
	const text = String(input ?? "").trim();
	if (!text) throw new OAuthError("请把登录后地址栏里的完整地址粘贴进来。");
	const head = text.split("#")[0];
	const query = head.includes("?") ? head.slice(head.indexOf("?") + 1) : head;
	const params = {};
	for (const part of query.split("&")) {
		if (!part) continue;
		const cut = part.indexOf("=");
		const rawName = cut < 0 ? part : part.slice(0, cut);
		const rawValue = cut < 0 ? "" : part.slice(cut + 1);
		try {
			params[decodeURIComponent(rawName.replace(/\+/g, " "))] = decodeURIComponent(rawValue.replace(/\+/g, " "));
		} catch {
			throw new OAuthError("粘贴的地址格式不对。");
		}
	}
	if (params.error) throw new OAuthError(`登录没有完成：${params.error_description || params.error}`);
	if (!params.code) throw new OAuthError("粘贴的地址里没有授权码（code）。请复制登录后跳转到的完整地址。");
	return { code: params.code, state: params.state || "" };
}

/** 把错误变成一句能看懂的话（网络错误可能是字符串） */
const failureText = error => (typeof error === "string" ? error : (error?.message ?? String(error)));

/**
 * 向登录服务发一次 POST（换令牌、刷新令牌都走这里）。
 * @param {object} preset OAUTH 里的预设
 * @param {object} body 请求体
 * @returns {Promise<object>} 解析后的 JSON
 * @throws {OAuthError} 连不上、状态码不对、返回不是 JSON 或带着 error 时
 */
async function tokenRequest(preset, body) {
	let response;
	try {
		response = await fetch({
			url: preset.tokenURL,
			method: "POST",
			headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": preset.userAgent },
			body: JSON.stringify(body),
			timeout: TOKEN_TIMEOUT,
		});
	} catch (error) {
		throw new OAuthError(`连不上 ${preset.label} 的登录服务：${failureText(error)}`);
	}
	let json = null;
	try {
		json = JSON.parse(typeof response.body === "string" ? response.body : "");
	} catch {
		json = null;
	}
	if (response.status < 200 || response.status >= 300) {
		let detail = "";
		if (json) {
			const code = typeof json.error === "string" ? json.error : (json.error?.message ?? "");
			const description = json.error_description || "";
			detail = code && description && code !== description ? `${code}（${description}）` : description || code;
		}
		if (!detail) detail = typeof response.body === "string" ? response.body.trim().slice(0, 200) : "";
		throw new OAuthError(`登录服务返回 ${response.status}：${detail || "没有说明"}`, response.status);
	}
	if (!json || typeof json !== "object" || Array.isArray(json)) throw new OAuthError("登录服务返回的内容看不懂。");
	if (json.error) throw new OAuthError(`登录服务报错：${json.error_description || json.error}`);
	if (!json.access_token && !json.accessToken) throw new OAuthError("登录服务没有返回 access_token。");
	return json;
}

/** 解出 JWT 里的 JSON 载荷（不校验签名）；解不出来返回 null */
function decodeJwtPayload(token) {
	try {
		const part = String(token ?? "").split(".")[1];
		if (!part) return null;
		const bytes = base64ToBytes(part);
		let text = "";
		try {
			text = decodeURIComponent(Array.from(bytes, byte => `%${byte.toString(16).padStart(2, "0")}`).join(""));
		} catch {
			text = String.fromCharCode(...bytes);
		}
		const value = JSON.parse(text);
		return value && typeof value === "object" ? value : null;
	} catch {
		return null;
	}
}

/** 从 id_token 或明确给出的字段里取 ChatGPT 账号编号 */
function accountIdFrom(idToken, explicit) {
	if (explicit) return String(explicit);
	const claims = decodeJwtPayload(idToken);
	const auth = claims?.["https://api.openai.com/auth"];
	const value = auth?.chatgpt_account_id ?? claims?.chatgpt_account_id ?? claims?.account_id ?? "";
	return value ? String(value) : "";
}

/** 到期时间：优先 expires_in（秒），其次 JWT 的 exp，再不然用默认值 */
function expiresAtFrom(json, accessToken, now, fallbackMs) {
	const seconds = Number(json.expires_in ?? json.expiresIn);
	if (Number.isFinite(seconds) && seconds > 0) return now + seconds * 1000;
	const claims = decodeJwtPayload(accessToken);
	if (Number.isFinite(claims?.exp)) return claims.exp * 1000;
	return fallbackMs;
}

/** 把换令牌接口的返回整理成存下来的凭据 */
function credentialsFromTokenResponse(provider, json, previous, now) {
	const accessToken = String(json.access_token ?? json.accessToken ?? "").trim();
	if (!accessToken) throw new OAuthError("登录服务没有返回 access_token。");
	const refreshToken = String(json.refresh_token ?? json.refreshToken ?? previous?.refresh_token ?? "").trim();
	const idToken = String(json.id_token ?? json.idToken ?? previous?.id_token ?? "").trim();
	const expiresAt = expiresAtFrom(json, accessToken, now, now + 60 * 60 * 1000);
	return {
		access_token: accessToken,
		...(refreshToken && { refresh_token: refreshToken }),
		...(idToken && { id_token: idToken }),
		expires_at: expiresAt,
		...(provider === "openai" && { account_id: accountIdFrom(idToken, json.account_id ?? json.accountId ?? previous?.account_id) || accountIdFrom(accessToken, "") }),
		updated_at: now,
	};
}

/**
 * 完成登录：用粘贴回来的回调地址里的授权码换令牌，保存起来。
 * @param {string} provider 服务商编号
 * @param {string} callback 登录后浏览器跳转到的完整地址（或查询串）
 * @param {{now?:number}} [options] now 是当前时间（毫秒时间戳），测试时可以传入
 * @returns {Promise<object>} 登录后的状态（同 oauthStatus）
 * @throws {OAuthError} 回调地址不对、流程过期、换令牌失败时
 */
export async function completeOAuth(provider, callback, { now = Date.now() } = {}) {
	const preset = OAUTH[provider];
	if (!preset) throw new OAuthError("这个服务商不支持订阅登录。");
	const { code, state } = parseCallback(callback);
	const pending = readPending(now);
	const flow = state ? pending[state] : undefined;
	if (!flow || flow.provider !== provider) throw new OAuthError("这次登录已经过期，或不是从当前面板发起的。请重新点一次「开始登录」。");
	const body = {
		grant_type: "authorization_code",
		code,
		client_id: preset.clientId,
		redirect_uri: flow.redirectURI || preset.redirectURI,
		code_verifier: flow.verifier,
		...(preset.exchangeState && { state }),
	};
	const json = await tokenRequest(preset, body);
	const credentials = credentialsFromTokenResponse(provider, json, null, now);
	writeCredentials(provider, credentials);
	delete pending[state];
	writePending(pending);
	return oauthStatus(provider, now);
}

/**
 * 用 refresh token 换新的 access token，并把新的令牌存回去（refresh token 可能会轮换）。
 * @param {string} provider 服务商编号
 * @param {{now?:number}} [options] now 是当前时间（毫秒时间戳），测试时可以传入
 * @returns {Promise<{accessToken:string,accountId:string}>} 新的 access token 与账号编号
 * @throws {OAuthError} 没有登录、没有 refresh token、刷新失败时
 */
export async function refreshOAuth(provider, { now = Date.now() } = {}) {
	const preset = OAUTH[provider];
	if (!preset) throw new OAuthError("这个服务商不支持订阅登录。");
	const credentials = readCredentials(provider);
	if (!credentials?.refresh_token) throw new OAuthError(`${preset.label} 的登录已过期，请到设置面板的「模型」页重新登录。`);
	try {
		const json = await tokenRequest(preset, {
			grant_type: "refresh_token",
			refresh_token: credentials.refresh_token,
			client_id: preset.clientId,
			...(preset.refreshScope && { scope: preset.refreshScope }),
		});
		const next = credentialsFromTokenResponse(provider, json, credentials, now);
		writeCredentials(provider, next);
		return { accessToken: next.access_token, accountId: next.account_id ?? "" };
	} catch (error) {
		// 别的请求可能刚好先刷新过，refresh token 已经轮换：这时直接用存下来的新令牌
		const latest = readCredentials(provider);
		const fresh = latest && latest.refresh_token !== credentials.refresh_token && latest.access_token;
		if (fresh && (Number(latest.expires_at) || 0) > now + EXPIRY_SKEW) return { accessToken: latest.access_token, accountId: latest.account_id ?? "" };
		throw error;
	}
}

/**
 * 取一个能用的 access token；快过期（或强制）时先用 refresh token 刷新。
 * @param {string} provider 服务商编号
 * @param {{force?:boolean,now?:number}} [options] force 为 true 时不管到期时间都刷新；now 是当前时间（毫秒时间戳）
 * @returns {Promise<{accessToken:string,accountId:string}>} access token 与账号编号
 * @throws {OAuthError} 没登录、登录已过期且没有 refresh token、刷新失败时
 */
export async function getAccessToken(provider, { force = false, now = Date.now() } = {}) {
	const preset = OAUTH[provider];
	if (!preset) throw new OAuthError("这个服务商不支持订阅登录。");
	const credentials = readCredentials(provider);
	if (!credentials || !(credentials.access_token || credentials.refresh_token)) throw new OAuthError(`还没有登录 ${preset.label} 订阅账号，请到设置面板的「模型」页登录。`);
	const expiresAt = Number(credentials.expires_at) || 0;
	const expiring = expiresAt > 0 && expiresAt <= now + EXPIRY_SKEW;
	if (credentials.refresh_token && (force || expiring || !credentials.access_token)) return refreshOAuth(provider, { now });
	if (expiring && !credentials.refresh_token) throw new OAuthError(`${preset.label} 的登录已过期，请到设置面板的「模型」页重新登录。`);
	return { accessToken: credentials.access_token, accountId: credentials.account_id ?? "" };
}

// ---------- 导入命令行工具的登录文件 ----------

/** 把各种写法的到期时间统一成毫秒时间戳；没给就看 JWT 的 exp，都没有是 0（表示不知道，遇到 401 再刷新） */
function normalizeExpires(value, accessToken) {
	const number = Number(value);
	if (Number.isFinite(number) && number > 0) return number > 1e12 ? number : number > 1e9 ? number * 1000 : number;
	const claims = decodeJwtPayload(accessToken);
	return Number.isFinite(claims?.exp) ? claims.exp * 1000 : 0;
}

/**
 * 从粘贴的 JSON 里整理出凭据。支持：
 * - Codex 的 auth.json：{ tokens: { access_token, refresh_token, id_token, account_id } }
 * - Claude 的凭据文件：{ claudeAiOauth: { accessToken, refreshToken, expiresAt } }
 * - 平铺的 { access_token, refresh_token, expires_at, account_id } 或驼峰写法
 * @param {string} provider 服务商编号
 * @param {string} text 粘贴的 JSON 文本
 * @param {{now?:number}} [options] now 是当前时间（毫秒时间戳）
 * @returns {object} 整理后的凭据
 * @throws {OAuthError} 不是 JSON、里面没有令牌时
 */
export function parseCredentials(provider, text, { now = Date.now() } = {}) {
	let raw;
	try {
		raw = JSON.parse(String(text ?? "").trim());
	} catch {
		throw new OAuthError("令牌内容不是 JSON，请粘贴完整的 JSON 文件内容。");
	}
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new OAuthError("令牌内容要是一个 JSON 对象。");
	const source = raw.tokens && typeof raw.tokens === "object" && !Array.isArray(raw.tokens) ? raw.tokens : raw.claudeAiOauth && typeof raw.claudeAiOauth === "object" && !Array.isArray(raw.claudeAiOauth) ? raw.claudeAiOauth : raw;
	const accessToken = String(source.access_token ?? source.accessToken ?? source.access ?? "").trim();
	const refreshToken = String(source.refresh_token ?? source.refreshToken ?? source.refresh ?? "").trim();
	const idToken = String(source.id_token ?? source.idToken ?? "").trim();
	if (!accessToken && !refreshToken) throw new OAuthError("令牌内容里没有 access_token 或 refresh_token。");
	const explicitAccount = source.account_id ?? source.accountId ?? source.chatgpt_account_id ?? "";
	const expiresAt = normalizeExpires(source.expires_at ?? source.expiresAt ?? source.expiresAtMs, accessToken);
	return {
		access_token: accessToken,
		...(refreshToken && { refresh_token: refreshToken }),
		...(idToken && { id_token: idToken }),
		...(expiresAt > 0 && { expires_at: expiresAt }),
		...(provider === "openai" && { account_id: accountIdFrom(idToken, explicitAccount) || accountIdFrom(accessToken, "") }),
		updated_at: now,
	};
}

/**
 * 导入命令行工具的登录文件，保存起来。
 * @param {string} provider 服务商编号
 * @param {string} text 粘贴的 JSON 文本
 * @param {{now?:number}} [options] now 是当前时间（毫秒时间戳）
 * @returns {object} 导入后的登录状态（同 oauthStatus）
 * @throws {OAuthError} 内容不对时
 */
export function importCredentials(provider, text, { now = Date.now() } = {}) {
	if (!OAUTH[provider]) throw new OAuthError("这个服务商不支持订阅登录。");
	const credentials = parseCredentials(provider, text, { now });
	writeCredentials(provider, credentials);
	return oauthStatus(provider, now);
}
