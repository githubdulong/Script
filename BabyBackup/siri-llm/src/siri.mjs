import { randomHex } from "./bytes.mjs";

/**
 * Siri（千问协议）的请求解析与响应事件生成。格式依据 2026-11-05 的真实抓包样本（对话、看图、画图）。
 *
 * 内部消息格式：{ role: "user"|"assistant", parts: ({type:"text",text} | {type:"image",mime,data})[] }
 */

/** 响应里的 model 字段：沿用真实服务端的值（已知客户端能正常处理），真正用的模型记录在面板里 */
export const SIRI_MODEL_ID = "qwenapp-apple-tqa";
/** 画图响应结束时，真实服务端把 model 换成了画图模型的名字 */
export const SIRI_IMAGE_MODEL_ID = "zaodian";
/** 视觉智能（相机识图）的响应结束时，真实服务端把 model 换成了识图模型的名字 */
export const SIRI_VISION_MODEL_ID = "qwenapp-apple-vqa-siri";

/** 图片被剥掉时替换成的说明，系统提示里要求模型据此如实回答 */
export const IMAGE_NOTICE = "[图片：当前模型不支持识图，看不到图片内容]";
/** 追问时带上的前文里，之前发过的图片不再保留，换成这句说明 */
export const IMAGE_GONE = "[图片：之前发送过一张图片，现在没有保留]";

/**
 * 判断请求是哪一种。Siri 的对话和 iOS 写作工具里的「撰写」发到同一个地址，区别在于要求的返回格式：
 * Siri 要的正文放在 content 里；写作工具要的正文放在 body 里，还要三条修改建议（refinements）。
 * 请求里的 response_configuration_group_id 也能看出来：Siri 是 siri.multimodal.noRTI，撰写是 compose_none。
 * 两个信号只要有一个指向「撰写」就算撰写。
 * @param {object} body 请求体 JSON
 * @returns {{mode:"chat"|"compose",contentKey:string}} mode 是请求种类；contentKey 是返回的 JSON 里放正文的键
 */
export function detectRequest(body) {
	const key = body?.response_format?.json_schema?.content_property;
	const group = String(body?.configuration?.response_configuration_group_id ?? "");
	const compose = /^compose/i.test(group) || (typeof key === "string" && key !== "" && key !== "content");
	return { mode: compose ? "compose" : "chat", contentKey: typeof key === "string" && key ? key : compose ? "body" : "content" };
}

/**
 * 客户端带回来的「之前的回答」可能是我们返回过的 JSON（{"content":…,"suggestions":…} 或 {"body":…,"refinements":…}）。
 * 把它还原成正文：模型看到一团 JSON，续写时也会输出 JSON，再被我们包一层，就显示成 JSON 原文了。
 * 只有形状完全对得上的才还原，其余（包括用户让模型写 JSON 的回答）原样保留。
 * @param {string} text 之前的回答
 * @returns {string} 正文；不是我们返回过的 JSON 时原样返回
 */
function unwrapReply(text) {
	if (!text.trimStart().startsWith("{")) return text;
	try {
		const json = JSON.parse(text);
		const ours = typeof json?.body === "string" ? Array.isArray(json.refinements) : typeof json?.content === "string" && (Array.isArray(json.suggestions) || typeof json.summary === "string");
		return ours ? (json.body ?? json.content) : text;
	} catch {
		return text;
	}
}

/**
 * 用户是靠说「问千问」「让千问……」才唤起这个入口的，这些话连同「嘿 Siri」会被原样转写进请求。
 * 对你自己的模型来说它们只是噪音，还会让模型以为是要它去向千问提问，所以发给模型之前先去掉开头的这一部分。
 * 中文放在字符串里再拼成正则：打包时字符串里的中文会被转义成纯 ASCII，写在正则字面量里则不会。
 */
const NAMES = ["通义千问", "千问", "Qwen"].join("|");
const WAKE = new RegExp(`^\\s*(?:${["嘿", "hey", "hi"].join("|")})\\s*siri[,，、\\s]*`, "i");
/** 「帮我问千问」「让千问」「请千问」「用千问」：[帮我] + 动词 + 千问，后面可以跟「一下」「吧」和标点 */
const ROUTE_VERB = new RegExp(
	`^(?:${["帮我", "帮忙", "麻烦", "请", "替我", "给我", "你"].join("|")})?(?:去|来)?(?:${["问问", "问一下", "问下", "问", "请教", "询问", "告诉", "让", "叫", "请", "用", "找", "跟", "对"].join("|")})\\s*(?:${NAMES})(?:大模型)?(?:一下|下|吧|呀|啊)?[,，、:：\\s]*(?:帮我|给我|替我|来|去)?\\s*`,
	"i",
);
/** 「千问，……」「千问帮我……」：把千问当称呼放在开头 */
const ROUTE_NAME = new RegExp(`^(?:${NAMES})(?:大模型)?(?:[,，、:：]\\s*|(?:帮我|帮忙|给我|替我)\\s*[,，、:：]?\\s*)`, "i");

/**
 * 去掉一句话开头的「嘿 Siri」和「问千问」「让千问」这类唤起说法，只留下真正要问的内容。
 * 只处理开头；「千问是什么」「介绍一下千问」这种把千问当话题的句子不会被改动；去掉之后什么都不剩时保持原样。
 * @param {string} text 转写出来的用户原话
 * @returns {string} 清理后的话
 */
export function cleanSpeech(text) {
	const noWake = text.replace(WAKE, "").trimStart();
	const route = ROUTE_VERB.exec(noWake) ?? ROUTE_NAME.exec(noWake);
	return (route ? noWake.slice(route[0].length) : noWake).trim() || noWake.trim() || text.trim();
}

/**
 * 解析 data URL 形式的图片。
 * @param {string} url `data:image/jpeg;base64,...`
 * @returns {{type:"image",mime:string,data:string}|null} 不是 base64 data URL 时返回 null
 */
function parseDataUrl(url) {
	const match = /^data:([^;,]+);base64,([\s\S]*)$/.exec(url);
	return match ? { type: "image", mime: match[1], data: match[2] } : null;
}

/**
 * 把请求体里的 input 转成内部消息。
 * 用户说的话会先去掉「嘿 Siri」和「问千问」这类唤起说法（见 cleanSpeech）；之前的回答如果是我们返回过的 JSON，还原成正文（见 unwrapReply）。
 * @param {object} body 请求体 JSON
 * @param {{clean?:boolean}} [options] clean 为 false 时不清理用户的话（写作工具里是打字输入的要求，不是语音）
 * @returns {{role:string,parts:object[]}[]} 没有有效内容的消息会被丢掉
 */
export function parseSiriRequest(body, { clean = true } = {}) {
	const messages = [];
	for (const item of Array.isArray(body?.input) ? body.input : []) {
		if (item?.type !== "message" || !item.message) continue;
		const { role, content } = item.message;
		const parts = [];
		for (const part of typeof content === "string" ? [{ text: content }] : Array.isArray(content) ? content : []) {
			if (part?.type === "image_url") {
				const image = typeof part.image_url?.url === "string" ? parseDataUrl(part.image_url.url) : null;
				if (image) parts.push(image);
			} else if (typeof part?.text === "string" && part.text.trim()) {
				const value = role === "assistant" ? unwrapReply(part.text) : clean ? cleanSpeech(part.text) : part.text;
				if (value.trim()) parts.push({ type: "text", text: value });
			}
		}
		if (parts.length) messages.push({ role: role === "assistant" ? "assistant" : "user", parts });
	}
	return messages;
}

/**
 * 把所有图片换成文字说明（给不支持识图的模型用）。
 * @param {{role:string,parts:object[]}[]} messages 内部消息
 * @param {string} [notice] 替换成的说明（默认是「模型不支持识图」）
 * @returns {{role:string,parts:object[]}[]} 新数组，不修改入参
 */
export function stripImages(messages, notice = IMAGE_NOTICE) {
	return messages.map(m => ({ ...m, parts: m.parts.map(p => (p.type === "image" ? { type: "text", text: notice } : p)) }));
}

/**
 * 追问发往 /v1/sessions/<会话号>/responses，会话号就是上一次响应里给出的那个。
 * @param {string|undefined} url 请求地址
 * @returns {string} 会话号；第一次提问（地址里没有会话号）时为空字符串
 */
export function sessionIdOf(url) {
	return /\/v1\/sessions\/([^/?#]+)\/responses(?:[?#]|$)/.exec(String(url ?? ""))?.[1] ?? "";
}

/**
 * 取最后一条用户消息里的第一行文字，去掉「嘿 Siri」和「问千问」这类唤起说法。
 * @param {{role:string,parts:object[]}[]} messages 内部消息
 * @returns {string} 用户说的话；没有时为空字符串
 */
export function userText(messages) {
	const last = messages.findLast(m => m.role === "user");
	const spoken = last?.parts.find(p => p.type === "text" && !p.text.startsWith("[图片："))?.text ?? "";
	return (spoken && cleanSpeech(spoken))
		.split("\n")[0]
		.trim();
}

/**
 * 从最后一条用户消息里取一个短标题，作为 Siri 响应里的 summary。
 * @param {{role:string,parts:object[]}[]} messages 内部消息
 * @returns {string} 最多 20 个字符
 */
export function deriveSummary(messages) {
	return Array.from(userText(messages)).slice(0, 20).join("") || "对话";
}

/**
 * 把请求体压缩成只看结构的样子（长文本折叠），用于 DEBUG 日志，方便对照追问等新格式。
 * @param {unknown} value 任意 JSON 值
 * @returns {unknown} 结构相同、长字符串被折叠的副本
 */
export function describeShape(value) {
	if (typeof value === "string") return value.length > 24 ? `${value.slice(0, 12)}…<长度 ${value.length}>` : value;
	if (Array.isArray(value)) return value.map(describeShape);
	if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, describeShape(v)]));
	return value;
}

/**
 * 按字符（而不是 UTF-16 码元）切分文本，避免把表情符号切成两半。
 * @param {string} text 文本
 * @param {number} size 每段最多多少个字符
 * @returns {string[]} 文本片段
 */
export function splitText(text, size) {
	const chars = Array.from(text);
	const chunks = [];
	for (let i = 0; i < chars.length; i += size) chunks.push(chars.slice(i, i + size).join(""));
	return chunks;
}

const E = {
	sessionCreated: "session.created",
	responseCreated: "session.response.created",
	choiceAdded: "session.response.choices[].added",
	itemAdded: "session.response.choices[].items[].added",
	contentAdded: "session.response.choices[].items[].message.content[].added",
	delta: "session.response.choices[].items[].message.content[].text.value.delta",
	valueDone: "session.response.choices[].items[].message.content[].text.value.done",
	annotationAdded: "session.response.choices[].items[].message.content[].text.annotations[].added",
	contentDone: "session.response.choices[].items[].message.content[].done",
	itemDone: "session.response.choices[].items[].done",
	choiceCompleted: "session.response.choices[].completed",
	choiceDone: "session.response.choices[].done",
	responseDone: "session.response.done",
	imageInProgress: "session.response.choices[].items[].image_generator_call.in_progress",
	imagePrompt: "session.response.choices[].items[].image_generator_call.prompt.done",
	imageGenerating: "session.response.choices[].items[].image_generator_call.generating",
	imageAdded: "session.response.choices[].items[].image_generator_call.images[].added",
	imageCompleted: "session.response.choices[].items[].image_generator_call.completed",
};

/**
 * 序列化一个 SSE 事件帧。载荷按真实格式双重包装：{"<事件名>": 载荷, "type": "<事件名>"}。
 * @param {string} name 事件名
 * @param {object} payload 载荷
 * @returns {string} 以空行结尾的 SSE 文本
 */
const frame = (name, payload) => `event: ${name}\ndata: ${JSON.stringify({ [name]: payload, type: name })}\n\n`;

/** JSON 字符串内部的转义（不含两端引号）；逐块转义再拼接，结果与整体转义等价 */
const escapeInner = text => JSON.stringify(text).slice(1, -1);

/** 生成 UUID v4 样式的 ID。Surge 的脚本环境没有可靠的 crypto.randomUUID，这里只是标识符，不涉及安全 */
const randomUUID = () => `${randomHex(8)}-${randomHex(4)}-4${randomHex(3)}-${(8 + Math.floor(Math.random() * 4)).toString(16)}${randomHex(3)}-${randomHex(12)}`;

const text = (value, annotations = []) => ({ text: { annotations, value }, type: "text" });
const messageItem = content => ({ type: "message", message: { role: "assistant", content } });

/**
 * 新会话的编号，样子和千问真实的一样。
 * @param {() => string} [uuid] 生成 UUID 的函数（供测试注入）
 * @returns {string} sess_ 加 UUID
 */
export const newSessionId = (uuid = randomUUID) => `sess_${uuid()}`;

/**
 * 所有响应共用的外壳：开头的会话 / 响应 / choice 三个事件，和结尾的 completed / done 三个事件。
 * 追问是在已有的会话里再发一次响应：会话早就建好了，开头不再发 session.created。
 * @param {{continueUrl:string,now:()=>number,uuid:()=>string,session?:{id:string,resumed:boolean}}} options 继续对话的网址，可注入的时间 / ID 函数，以及会话（不给就新建一个）
 * @returns {{opening:()=>string,closing:(output:object[],model:string)=>string}} 开头和结尾的 SSE 文本
 */
function envelope({ continueUrl, now, uuid, session }) {
	const sessionId = session?.id ?? newSessionId(uuid);
	const responseId = `resp_${uuid().replaceAll("-", "")}`;
	const choiceId = `choice_${uuid()}`;
	const createdAt = now();
	const created = () =>
		frame(E.sessionCreated, {
			expires_at: createdAt + 600,
			expires_after: { seconds: 600, anchor: "last_active_at" },
			last_active_at: createdAt,
			created_at: createdAt,
			id: sessionId,
			object: "session",
		});
	return {
		opening: () =>
			(session?.resumed ? "" : created()) +
			frame(E.responseCreated, { notices: [], session_id: sessionId, created_at: createdAt, model: SIRI_MODEL_ID, id: responseId, choices: [], object: "session.response" }) +
			frame(E.choiceAdded, { index: 0, choice: { output: [], id: choiceId, continue_url: continueUrl, status: "incomplete" } }),
		closing: (output, model) => {
			const completed = { output, moderation: [], id: choiceId, continue_url: continueUrl, status: "completed" };
			return (
				frame(E.choiceCompleted, { index: 0, choice: completed }) +
				frame(E.choiceDone, { index: 0, choice: completed }) +
				frame(E.responseDone, { notices: [], session_id: sessionId, created_at: now(), model, id: responseId, choices: [completed], object: "session.response" })
			);
		},
	};
}

/**
 * 创建一次文字回答的事件生成器。
 * 正文以「JSON 文本的片段」形式流出：全部 delta 拼起来是 {"content":"…","suggestions":["","",""],"summary":"…"}。
 * 写作工具要的是 {"body":"…","refinements":[…]}：用 contentKey 换掉放正文的键，用 rest 换掉正文之后的其余成员。
 * @param {{continueUrl:string,summary?:string,contentKey?:string,rest?:string,model?:string,session?:{id:string,resumed:boolean},annotations?:object[],now?:()=>number,uuid?:()=>string}} options 参数；
 *   contentKey 是放正文的键（默认 content）；rest 是正文之后的 JSON 成员，以逗号开头（默认是 suggestions 和 summary）；model 是响应结束时的 model 字段（默认 qwenapp-apple-tqa，视觉智能是 qwenapp-apple-vqa-siri）；
 *   session 是这条响应所属的会话（id 是会话号，resumed 为真表示追问、不再发 session.created；不给就新建一个会话）；annotations 是联网引用卡片数组；now/uuid 供测试注入
 * @returns {{start:()=>string,delta:(text:string)=>string,finish:()=>string}} 每个方法返回要写出的 SSE 文本
 */
export function createSiriResponse({ continueUrl, summary, contentKey = "content", rest, model = SIRI_MODEL_ID, session, annotations = [], now = () => Math.floor(Date.now() / 1000), uuid = randomUUID }) {
	const shell = envelope({ continueUrl, now, uuid, session });
	const head = `{${JSON.stringify(contentKey)}:"`;
	const members = rest ?? `, "suggestions":["", "", ""], "summary": ${JSON.stringify(summary)}`;
	const cites = Array.isArray(annotations) ? annotations : [];
	let full = "";
	let started = false;
	const deltaFrame = fragment => {
		full += fragment;
		return frame(E.delta, { item_index: 0, choice_index: 0, content_index: 0, delta: fragment });
	};

	return {
		/** 开头五个事件（会话、响应、choice、item、空内容） */
		start: () => shell.opening() + frame(E.itemAdded, { choice_index: 0, item: messageItem([]), index: 0 }) + frame(E.contentAdded, { item_index: 0, choice_index: 0, index: 0, content: text("") }),
		/** 一段模型输出文本 → 一个 delta 事件 */
		delta(chunk) {
			const prefix = started ? "" : head;
			started = true;
			return deltaFrame(prefix + escapeInner(chunk));
		},
		/** 补上 JSON 结尾，发出联网引用事件（若有），再依次发出各层 done / completed 事件 */
		finish() {
			const tail = `${started ? "" : head}"${members}}`;
			started = true;
			const tailFrame = deltaFrame(tail);
			const citationFrames = cites.map((annotation, index) => frame(E.annotationAdded, { annotation, item_index: 0, choice_index: 0, content_index: 0, index })).join("");
			const content = text(full, cites);
			const message = messageItem([content]);
			return (
				tailFrame +
				frame(E.valueDone, { item_index: 0, choice_index: 0, content_index: 0, value: full }) +
				citationFrames +
				frame(E.contentDone, { item_index: 0, choice_index: 0, index: 0, content }) +
				frame(E.itemDone, { choice_index: 0, item: message, index: 0 }) +
				shell.closing([message], model)
			);
		},
	};
}

/**
 * 一次性生成完整的文字响应体（Surge 的脚本只能一次返回整个响应，不能边生成边发）。
 * @param {{text:string,continueUrl:string,summary:string,model?:string,session?:{id:string,resumed:boolean},annotations?:object[],chunkSize?:number}} options 回答文本等参数
 * @returns {string} 完整的 SSE 文本
 */
export function buildSiriBody({ text: answer, continueUrl, summary, model, session, annotations, chunkSize = 40 }) {
	const siri = createSiriResponse({ continueUrl, summary, model, session, annotations });
	return siri.start() + splitText(answer, chunkSize).map(chunk => siri.delta(chunk)).join("") + siri.finish();
}

/**
 * 生成写作工具（撰写）的响应体：事件和文字回答完全一样，只是 JSON 是 {"body":"正文","refinements":["建议","建议","建议"]}。
 * @param {{text:string,refinements:string[],continueUrl:string,contentKey?:string,session?:{id:string,resumed:boolean},chunkSize?:number}} options
 *   text 是正文；refinements 是修改建议（恰好三条）；contentKey 是请求要求的放正文的键（默认 body）
 * @returns {string} 完整的 SSE 文本
 */
export function buildComposeBody({ text: body, refinements, continueUrl, contentKey = "body", session, chunkSize = 40 }) {
	const rest = `, "refinements":[${refinements.map(item => JSON.stringify(item)).join(", ")}]`;
	const siri = createSiriResponse({ continueUrl, contentKey, rest, session });
	return siri.start() + splitText(body, chunkSize).map(chunk => siri.delta(chunk)).join("") + siri.finish();
}

/**
 * 生成画图响应体：第一个 item 是 image_generator_call（排队 → 生成 → 完成的一串事件），
 * 第二个 item 是 assistant 消息，里面先是图片，再是一段文字说明。
 * @param {{url:string,width:number,height:number,prompt:string,caption:string,summary:string,continueUrl:string,session?:{id:string,resumed:boolean},now?:()=>number,uuid?:()=>string}} options
 *   url 是图片地址；prompt 是画图用的描述；caption 是显示在图片下面的文字
 * @returns {string} 完整的 SSE 文本
 */
export function buildSiriImageBody({ url, width, height, prompt, caption, summary, continueUrl, session, now = () => Math.floor(Date.now() / 1000), uuid = randomUUID }) {
	const shell = envelope({ continueUrl, now, uuid, session });
	const call = (status, fields) => ({ type: "image_generator_call", image_generator_call: { ...fields, status } });
	const finished = call("completed", { tool_name: "image_generator", images: [{ url }], prompt });
	const image = { type: "image_generator_image", image_generator_image: { width, prompt, url, height } };
	const json = JSON.stringify({ content: caption, suggestions: ["", "", ""], summary });
	const message = messageItem([image, text(json)]);
	return (
		shell.opening() +
		frame(E.itemAdded, { choice_index: 0, item: call("completed", { images: [], prompt: "" }), index: 0 }) +
		frame(E.imageInProgress, { item_index: 0, choice_index: 0, item: call("in_progress", { images: [], prompt: "" }) }) +
		frame(E.imagePrompt, { item_index: 0, choice_index: 0, prompt }) +
		frame(E.imageGenerating, { item_index: 0, choice_index: 0, item: call("generating", { images: [], prompt }) }) +
		frame(E.imageAdded, { item_index: 0, image: { url }, choice_index: 0, index: 0 }) +
		frame(E.imageCompleted, { item_index: 0, choice_index: 0, item: finished }) +
		frame(E.itemDone, { choice_index: 0, item: finished, index: 0 }) +
		frame(E.itemAdded, { choice_index: 0, item: messageItem([]), index: 1 }) +
		frame(E.contentAdded, { item_index: 1, choice_index: 0, index: 0, content: image }) +
		frame(E.contentDone, { item_index: 1, choice_index: 0, index: 0, content: image }) +
		frame(E.contentAdded, { item_index: 1, choice_index: 0, index: 1, content: text("") }) +
		frame(E.delta, { item_index: 1, choice_index: 0, content_index: 1, delta: json }) +
		frame(E.valueDone, { item_index: 1, choice_index: 0, content_index: 1, value: json }) +
		frame(E.contentDone, { item_index: 1, choice_index: 0, index: 1, content: text(json) }) +
		frame(E.itemDone, { choice_index: 0, item: message, index: 1 }) +
		shell.closing([finished, message], SIRI_IMAGE_MODEL_ID)
	);
}
