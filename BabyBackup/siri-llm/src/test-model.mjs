import { callModel } from "./llm.mjs";

/** 最简单的测试问题：回答越短越快、越省钱 */
export const PING = "只回复：pong";

/**
 * 向模型发一次真实的提问，看密钥、地址、模型名是否都对。
 * 面板脚本（点刷新按钮）和设置面板的「测试」按钮都用它，走的就是 Siri 提问时同一条路。
 * @param {object} cfg resolveConfig 的成功结果
 * @param {{text?:string,timeout?:number}} [options] text 是要问的话（默认 PING）；timeout 是最多等多少秒（默认用配置里的）
 * @returns {Promise<{provider:string,model:string,ok:boolean,ms:number,reply?:string,error?:string}>} 测试结果；成功时有模型的回答，失败时有原因
 */
export async function testModel(cfg, { text = PING, timeout = cfg.timeout } = {}) {
	const started = Date.now();
	const base = { provider: cfg.provider, model: cfg.model };
	try {
		const reply = await callModel(cfg, [{ role: "user", parts: [{ type: "text", text }] }], { timeout });
		return { ...base, ok: true, ms: Date.now() - started, reply: reply.text.trim() };
	} catch (error) {
		return { ...base, ok: false, ms: Date.now() - started, error: error?.message ?? String(error) };
	}
}
