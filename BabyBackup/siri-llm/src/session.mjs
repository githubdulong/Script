import { Storage } from "./deps.mjs";
import { log } from "./log.mjs";
import { IMAGE_GONE, stripImages } from "./siri.mjs";

/** 追问的请求里只有新的一句话，前文要自己记：回答之后把对话存下来，追问时按会话号取回 */
const KEY = "SiriLLMSessions";
/** 一段对话隔多久没有后续就忘掉（千问自己的会话十分钟过期，这里放宽一些） */
export const KEEP_MS = 60 * 60 * 1000;
/** 最多记几段对话；每段最多几条消息、几个字（存储是整块读写，不能让它一直长） */
export const KEEP_SESSIONS = 6;
export const KEEP_MESSAGES = 24;
export const KEEP_CHARS = 24_000;

/** 读出所有已存的对话 { 会话号: { t: 最后一次回答的时间, messages } }；没有或坏了都当作空 */
function readSessions() {
	const sessions = Storage.getItem(KEY, {});
	return sessions && typeof sessions === "object" && !Array.isArray(sessions) ? sessions : {};
}

const charsOf = messages => messages.reduce((sum, message) => sum + message.parts.reduce((count, part) => count + (part.text?.length ?? 0), 0), 0);

/** 太长就从最早的开始丢，并保证开头是用户说的话 */
function fit(messages) {
	let kept = messages.slice(-KEEP_MESSAGES);
	while (kept.length && (kept[0].role !== "user" || charsOf(kept) > KEEP_CHARS)) kept = kept.slice(1);
	return kept;
}

/**
 * 取回一段对话的前文。
 * @param {string} id 会话号
 * @param {number} [now] 现在的时间（毫秒），供测试注入
 * @returns {{role:string,parts:object[]}[]} 前文；没存过或已过期时是空数组
 */
export function recallConversation(id, now = Date.now()) {
	const entry = readSessions()[id];
	return Array.isArray(entry?.messages) && now - entry.t < KEEP_MS ? entry.messages : [];
}

/**
 * 存下一段对话（到这次回答为止）。图片不留，只留一句说明；太长的前文从最早的开始丢；只留最近的几段。
 * 这是尽力而为：存不下不影响本次回答，只是追问时模型看不到前文。
 * @param {string} id 会话号
 * @param {{role:string,parts:object[]}[]} messages 到这次回答为止的全部消息
 * @param {number} [now] 现在的时间（毫秒），供测试注入
 * @returns {boolean} 是否存成功
 */
export function rememberConversation(id, messages, now = Date.now()) {
	try {
		const kept = fit(stripImages(messages, IMAGE_GONE));
		const others = Object.entries(readSessions()).filter(([key, entry]) => key !== id && now - entry?.t < KEEP_MS);
		if (kept.length) others.push([id, { t: now, messages: kept }]);
		if (Storage.setItem(KEY, Object.fromEntries(others.slice(-KEEP_SESSIONS))) === false) throw new Error("写入本地存储失败");
		return true;
	} catch (error) {
		log.warn(`没能存下这段对话，追问时模型会看不到前文：${error?.message ?? error}`);
		return false;
	}
}
