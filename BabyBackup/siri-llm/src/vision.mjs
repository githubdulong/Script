/**
 * 视觉智能（用相机对着东西拍一下）：提示词、不能识图时的说明、给回答起标题。
 *
 * 它的请求和 Siri 对话是同一个格式（要的返回也是 content / suggestions / summary），
 * 区别是：用户消息里只有一张照片，没有文字；服务端的真实响应结束时 model 是 qwenapp-apple-vqa-siri。
 */

/** 内置的视觉智能提示词。可以用模块参数 VisionPrompt 或设置面板换成自己的 */
export const DEFAULT_VISION_PROMPT = [
	"你是 iPhone 视觉智能背后的助手。用户用相机对着某样东西拍了一张照片，通常不会再说话。",
	"先说明图里主要是什么；认得出具体的物品、商品、地点、动植物、作品，就给出名称，再补几条有用的信息，比如特点、用途、大概价格、注意事项。",
	"图里有文字就读出来；是外文的，附上中文翻译。是菜单、说明书、路牌这类，说明它在讲什么。",
	"用户接着提问时，针对照片和前面的对话回答，不要把整张图再说一遍。",
	"回答简洁，分成短段落。不要寒暄，不要说「根据图片」「从图中可以看出」这类套话，不要使用 emoji。",
	"看不清或无法确定时如实说明，不要编造。",
].join("\n");

/**
 * 当前模型不能识图时，直接显示给用户的说明（不去问模型：问了也只会得到一句「我看不到图片」）。
 * @param {{label:string,model:string}} cfg resolveConfig 的成功结果
 * @returns {string} 分行的说明
 */
export const noVisionText = cfg => ["当前的模型不能识图", `服务商：${cfg.label} · ${cfg.model}`, "视觉智能需要能识图的模型，Grok、Claude、ChatGPT、Gemini 和 DeepSeek 的 deepseek-flash 都可以。", "也可以在设置面板的「接管」里关掉「视觉智能」，让它交给千问。"].join("\n");

/** 标题里不要的符号：Markdown 的加粗、标题、引用、代码、分割线 */
const MARKDOWN = /[*#>`_~-]+/g;
/** 一句话的结尾。中文标点放在数组里再拼成正则：打包时字符串里的中文会被转义成纯 ASCII，写在正则字面量里则不会 */
const SENTENCE_END = new RegExp(`[${["。", "！", "？", "；", ".", "!", "?"].join("")}]`);

/**
 * 给视觉智能的回答起个标题（响应里的 summary）：取第一句话，去掉 Markdown 符号，最多 20 个字。
 * @param {string} text 模型的回答
 * @returns {string} 标题；回答里什么都没有时是「视觉智能」
 */
export function visionSummary(text) {
	const line =
		text
			.split("\n")
			.map(item => item.replace(MARKDOWN, "").trim())
			.find(Boolean) ?? "";
	return Array.from(line.split(SENTENCE_END)[0].trim()).slice(0, 20).join("") || "视觉智能";
}
