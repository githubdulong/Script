import { Storage } from "./deps.mjs";
import { APP } from "./platform.mjs";

/** 持久化键名：请求脚本写入，面板脚本读取（Surge 里不同脚本共享数据必须用同一个显式键名） */
const KEY = "SiriLLM";
/** 图片存在 SiriLLMImage_<id>，值是 { mime, b64 }；大图拆成几块，后面的块存在 SiriLLMImage_<id>_<序号>，值是 { b64 } */
const IMAGE_PREFIX = "SiriLLMImage_";
/** 每块 b64 的字符数（4 的倍数）。Surge 单个存储值最大 4MB，留足余量 */
export const CHUNK_CHARS = 3_000_000;
/** 一张图最多拆几块 */
export const MAX_CHUNKS = 4;
/** 本地最多留几张图、所有图加起来最多几块 */
const KEEP_IMAGES = 5;
const KEEP_CHUNKS = 6;
/** 请求记录最多留几条（设置面板的「最近请求」用） */
export const KEEP_HISTORY = 20;

/**
 * 读取已保存的状态。
 * @returns {{last?:object,test?:object,balance?:object,images?:{id:string,n:number}[],history?:object[],ok?:number,fail?:number,passed?:number}} 没有数据时是空对象
 */
export function readState() {
	const state = Storage.getItem(KEY, {});
	return state && typeof state === "object" ? state : {};
}

/**
 * 合并写入状态。
 * @param {object} patch 要更新的字段
 */
function patchState(patch) {
	Storage.setItem(KEY, { ...readState(), ...patch });
}

/**
 * 把一条记录放到请求记录的最前面，只留最近的 KEEP_HISTORY 条。
 * @param {object[]|undefined} history 现有的记录
 * @param {object} entry 新记录
 * @returns {object[]} 新的记录列表
 */
const pushHistory = (history, entry) => [entry, ...(Array.isArray(history) ? history : [])].slice(0, KEEP_HISTORY);

/**
 * 记录一次请求的结果，并累加成功 / 失败次数。
 * @param {{ok:boolean,kind:"text"|"image",feature?:"chat"|"compose"|"vision",provider?:string,label?:string,model?:string,ms:number,chars:number,error?:string}} result 本次结果
 */
export function recordRequest(result) {
	const state = readState();
	const entry = { ...result, t: Date.now(), error: result.error?.slice(0, 200) };
	patchState({
		ok: (state.ok ?? 0) + (result.ok ? 1 : 0),
		fail: (state.fail ?? 0) + (result.ok ? 0 : 1),
		last: entry,
		history: pushHistory(state.history, entry),
	});
}

/**
 * 记录一次「原样交给千问」：这一类功能在设置里关掉了。不计入成功 / 失败，只累加放行次数并留一条记录。
 * @param {"chat"|"compose"|"vision"} feature 是哪一类功能的请求
 */
export function recordPass(feature) {
	const state = readState();
	patchState({ passed: (state.passed ?? 0) + 1, history: pushHistory(state.history, { pass: true, feature, t: Date.now() }) });
}

/**
 * 记录一次「测试模型」的结果（不计入累计次数）。只存这几项，模型的回答不存。
 * @param {{ok:boolean,ms:number,provider?:string,model?:string,error?:string}} result 测试结果
 */
export function recordTest({ ok, ms, provider, model, error }) {
	patchState({ test: { ok, ms, provider, model, t: Date.now(), error: error?.slice(0, 200) } });
}

/** 清除累计次数、放行次数、请求记录、最近一次请求和测试结果（余额缓存和已生成的图片不动） */
export function resetStats() {
	patchState({ ok: 0, fail: 0, passed: 0, last: undefined, test: undefined, history: undefined });
}

/**
 * 保存余额查询结果，用于一段时间内不重复请求。
 * @param {{id:string,text:string}} balance 余额文本与它属于哪个账号（服务商 + 密钥指纹）
 */
export function saveBalance(balance) {
	patchState({ balance: { ...balance, t: Date.now() } });
}

const chunkKey = (id, index) => `${IMAGE_PREFIX}${id}${index ? `_${index}` : ""}`;

/** 把图片按块存进 Surge 本地存储（有一块写失败就撤回已写的），再按张数和块数淘汰最旧的 */
export function saveImage({ id, mime, b64 }) {
	const parts = Math.max(1, Math.ceil(b64.length / CHUNK_CHARS));
	const written = [];
	try {
		for (let index = 0; index < parts; index++) {
			const key = chunkKey(id, index);
			const piece = b64.slice(index * CHUNK_CHARS, (index + 1) * CHUNK_CHARS);
			written.push(key);
			if (Storage.setItem(key, index ? { b64: piece } : { mime, b64: piece, ...(parts > 1 && { parts }) }) === false) throw new Error(`图片没能写进 ${APP} 本地存储。`);
		}
	} catch (error) {
		for (const key of written) Storage.removeItem(key);
		throw error;
	}
	const kept = [...(readState().images ?? []).map(entry => (typeof entry === "string" ? { id: entry, n: 1 } : entry)), { id, n: parts }];
	let chunks = kept.reduce((sum, entry) => sum + entry.n, 0);
	while (kept.length > 1 && (kept.length > KEEP_IMAGES || chunks > KEEP_CHUNKS)) {
		const old = kept.shift();
		chunks -= old.n;
		for (let index = 0; index < old.n; index++) Storage.removeItem(chunkKey(old.id, index));
	}
	patchState({ images: kept });
}

/** 读回之前存的图片（把各块拼起来）；找不到、缺块或内容坏了返回 null */
export function loadImage(id) {
	const head = Storage.getItem(chunkKey(id, 0));
	const parts = head?.parts ?? 1;
	if (typeof head?.b64 !== "string" || !Number.isInteger(parts) || parts < 1 || parts > MAX_CHUNKS) return null;
	const pieces = [head.b64];
	for (let index = 1; index < parts; index++) {
		const piece = Storage.getItem(chunkKey(id, index))?.b64;
		if (typeof piece !== "string") return null;
		pieces.push(piece);
	}
	return { mime: head.mime, b64: pieces.join("") };
}

/** 续聊会话历史（独立键名，不与统计状态混在一起；只存纯文本，避免 base64 图片占满存储） */
const SESSIONS_KEY = "SiriLLMSessions";
const KEEP_SESSIONS = 5;
const MAX_SESSION_MESSAGES = 20;
const MAX_SESSION_TEXT_CHARS = 4000;

const sanitizeSessionMessages = messages =>
	messages
		.slice(-MAX_SESSION_MESSAGES)
		.map(message => ({
			role: message.role === "assistant" ? "assistant" : "user",
			parts: (Array.isArray(message.parts) ? message.parts : [])
				.map(part => (part?.type === "image" ? { type: "text", text: "[图片]" } : typeof part?.text === "string" && part.text.trim() ? { type: "text", text: part.text.slice(0, MAX_SESSION_TEXT_CHARS) } : null))
				.filter(Boolean),
		}))
		.filter(message => message.parts.length > 0);

/**
 * 读取指定 sessionId 缓存的对话历史。
 * @param {string} id 会话编号
 * @returns {{role:string,parts:{type:"text",text:string}[]}[]} 历史消息；没有时为空数组
 */
export function loadSession(id) {
	if (!id) return [];
	const list = Storage.getItem(SESSIONS_KEY, []);
	const hit = Array.isArray(list) ? list.find(entry => entry?.id === id) : null;
	return Array.isArray(hit?.messages) ? hit.messages : [];
}

/**
 * 保存指定 sessionId 的对话历史，只保留最近的 KEEP_SESSIONS 个会话。
 * @param {string} id 会话编号
 * @param {{role:string,parts:object[]}[]} messages 完整消息列表
 */
export function saveSession(id, messages) {
	if (!id) return;
	const clean = sanitizeSessionMessages(messages);
	if (!clean.length) return;
	const list = Storage.getItem(SESSIONS_KEY, []);
	const kept = (Array.isArray(list) ? list : []).filter(entry => entry?.id && entry.id !== id);
	kept.push({ id, messages: clean, t: Date.now() });
	Storage.setItem(SESSIONS_KEY, kept.slice(-KEEP_SESSIONS));
}
