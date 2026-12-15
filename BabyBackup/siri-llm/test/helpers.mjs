import { createServer } from "node:http";

/**
 * 把 SSE 文本拆成 {event, data(已解析 JSON)} 数组。
 * @param {string} raw 完整 SSE 文本
 * @returns {{event:string,data:any}[]} 事件列表
 */
export function parseFrames(raw) {
	return raw
		.split("\n\n")
		.map(block => block.trim())
		.filter(Boolean)
		.map(block => {
			const [eventLine, dataLine] = block.split("\n");
			return { event: eventLine.slice("event: ".length), data: JSON.parse(dataLine.slice("data: ".length)) };
		});
}

const DELTA = "session.response.choices[].items[].message.content[].text.value.delta";

/**
 * 把所有 delta 拼起来并解析成最终的 JSON 对象。
 * @param {{event:string,data:any}[]} frames 事件列表
 * @returns {{raw:string,json:any,count:number}} 拼接后的原文、解析结果与 delta 数量
 */
export function joinDeltas(frames) {
	const deltas = frames.filter(f => f.event === DELTA).map(f => f.data[DELTA].delta);
	const raw = deltas.join("");
	return { raw, json: JSON.parse(raw), count: deltas.length };
}

/**
 * 构造 Siri 请求体（与真实抓包同构）。
 * @param {object[]} content 消息内容数组（text / image_url）
 * @returns {object} 请求体
 */
export const siriBody = content => ({ input: [{ type: "message", message: { role: "user", content } }] });

/**
 * 按模块模板的写法拼出 argument 字符串：Key="值"&Key2="值2"。
 * @param {Record<string, string>} values 参数
 * @returns {string} argument 字符串
 */
export const argString = values =>
	Object.entries(values)
		.map(([key, value]) => `${key}="${value}"`)
		.join("&");

/**
 * 启动一个本地假上游，记录收到的请求，并按 respond 回包。
 * @param {(req: {url:string,method:string,headers:object,body:any}, res: import("node:http").ServerResponse) => void | Promise<void>} respond 回包函数
 * @returns {Promise<{url:string,requests:object[],close:()=>Promise<void>}>} 服务信息
 */
export async function startUpstream(respond) {
	const requests = [];
	const server = createServer(async (req, res) => {
		const chunks = [];
		for await (const chunk of req) chunks.push(chunk);
		const text = Buffer.concat(chunks).toString();
		const record = { url: req.url, method: req.method, headers: req.headers, body: text ? JSON.parse(text) : null };
		requests.push(record);
		await respond(record, res);
	});
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	return {
		url: `http://127.0.0.1:${server.address().port}`,
		requests,
		close: () => {
			server.closeAllConnections();
			return new Promise(resolve => server.close(resolve));
		},
	};
}

/**
 * 以 JSON 回包。
 * @param {import("node:http").ServerResponse} res 响应
 * @param {object|string} body 响应体（对象会被序列化）
 * @param {number} [status=200] 状态码
 */
export function reply(res, body, status = 200) {
	res.writeHead(status, { "content-type": "application/json" });
	res.end(typeof body === "string" ? body : JSON.stringify(body));
}

/**
 * 以二进制回包（用来模拟图片下载）。
 * @param {import("node:http").ServerResponse} res 响应
 * @param {Uint8Array} bytes 内容
 * @param {string} [type="image/png"] Content-Type
 */
export function replyBytes(res, bytes, type = "image/png") {
	res.writeHead(200, { "content-type": type });
	res.end(Buffer.from(bytes));
}

/**
 * 测试期间换掉 $httpClient 的某个方法（用来模拟传输错误、慢响应），测试结束时还原。
 * @param {import("node:test").TestContext} t 当前测试
 * @param {string} method 方法名，如 post、get
 * @param {(options:object,callback:Function,count:number)=>void} handler 收到请求时的处理；callback 的用法同 $httpClient：callback("错误说明") 或 callback(null, 响应, 响应体)；count 是这一轮的第几次调用
 * @returns {object[]} 每次调用收到的请求选项（清空它就是重新计数）
 */
export function stubHttp(t, method, handler) {
	const original = globalThis.$httpClient[method];
	t.after(() => {
		globalThis.$httpClient[method] = original;
	});
	const seen = [];
	globalThis.$httpClient[method] = (options, callback) => {
		seen.push(options);
		handler(options, callback, seen.length);
	};
	return seen;
}

/** 造一个只有文件头的假 PNG（够识别格式和尺寸，不是能显示的图） */
export function fakePng(width, height, extra = 0) {
	const bytes = new Uint8Array(33 + extra);
	bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
	new DataView(bytes.buffer).setUint32(16, width);
	new DataView(bytes.buffer).setUint32(20, height);
	return bytes;
}

/** 造一个只有 SOF0 段的假 JPEG */
export function fakeJpeg(width, height) {
	return Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
}

/** 造一个只有文件头的假 WebP；kind 是 "VP8X"、"VP8L" 或 "VP8 " */
export function fakeWebp(kind, width, height) {
	const bytes = new Uint8Array(32);
	bytes.set([...Buffer.from("RIFF"), 24, 0, 0, 0, ...Buffer.from("WEBP"), ...Buffer.from(kind), 10, 0, 0, 0]);
	if (kind === "VP8X") {
		const w = width - 1;
		const h = height - 1;
		bytes.set([w & 255, (w >> 8) & 255, (w >> 16) & 255, h & 255, (h >> 8) & 255, (h >> 16) & 255], 24);
	} else if (kind === "VP8L") {
		const bits = (width - 1) | ((height - 1) << 14);
		bytes.set([0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255], 20);
	} else {
		bytes.set([0, 0, 0, 0x9d, 0x01, 0x2a, width & 255, width >> 8, height & 255, height >> 8], 20);
	}
	return bytes;
}

/**
 * 一个常用的假上游：同一个地址同时提供对话、画图、下载图片和余额接口，方便端到端测试。
 * @param {object} handlers 可选的覆盖：chat(req)、image(req)、file(req) 返回 { status?, body } 或 { bytes }
 * @returns {Promise<{url:string,requests:object[],close:()=>Promise<void>}>} 服务信息
 */
export function startFakeProvider(handlers = {}) {
	return startUpstream((req, res) => {
		const path = req.url.split("?")[0];
		const route = path.endsWith("/chat/completions") || path.endsWith("/messages") || path.endsWith("/responses") ? "chat" : path.endsWith("/images/generations") ? "image" : path.startsWith("/files/") ? "file" : "other";
		const result = handlers[route]?.(req) ?? { status: 404, body: { error: { message: `没有准备 ${route} 的假回复` } } };
		if (result.bytes) return replyBytes(res, result.bytes, result.type);
		return reply(res, result.body, result.status ?? 200);
	});
}

/**
 * 构造写作工具里「撰写」发来的请求体（和真实抓包同构：group id 是 compose_none，要求返回 {body, refinements}）。
 * @param {object[]} content 用户这条消息的内容数组（text / image_url）
 * @param {object} [extra] 要覆盖的顶层字段；传 input 可以换成多轮对话
 * @returns {object} 请求体
 */
export const composeBody = (content, extra = {}) => ({
	client_tools: [{ type: "function", function: { name: "RequestUserInfoTool", strict: true } }],
	configuration: { query: { locale: "zh_CN", os_major_version: 27, platform: "iOS" }, response_configuration_group_id: "compose_none", template_variable_definition_overrides: [], template_variables: [] },
	input: [{ type: "message", message: { role: "user", content } }],
	response_format: {
		type: "json_schema",
		json_schema: {
			content_property: "body",
			name: "response",
			strict: true,
			schema: { type: "object", properties: { body: { type: "string" }, refinements: { type: "array", items: { type: "string" } } }, required: ["body", "refinements"], additionalProperties: false },
		},
	},
	server_tools: [{ type: "image_generator" }],
	stream: true,
	...extra,
});

/** 三种功能向千问发请求时真实的 User-Agent（来自抓包） */
export const AGENTS = {
	chat: "Siri (iPhone - Version 27.3.0)",
	compose: "WritingTools (iPhone - Version 27.3.0)",
	vision: "VisualIntelligence (iPhone - Version 27.3.0)",
};

/**
 * 构造视觉智能（相机识图）发来的请求体（和真实抓包同构：group id 是 siri.visualIntelligenceCamera，用户消息里只有一张照片）。
 * @param {object[]} content 用户这条消息的内容数组（真实的请求里只有一个 image_url）
 * @param {object} [extra] 要覆盖的顶层字段
 * @returns {object} 请求体
 */
export const visionBody = (content, extra = {}) => ({
	client_tools: [{ type: "function", function: { name: "call_emergency_services", strict: true } }],
	configuration: { query: { locale: "zh_CN", os_major_version: 27, platform: "iOS" }, response_configuration_group_id: "siri.visualIntelligenceCamera", template_variable_definition_overrides: [], template_variables: [] },
	input: [{ type: "message", message: { role: "user", content } }],
	response_format: {
		type: "json_schema",
		json_schema: {
			content_property: "content",
			name: "response",
			strict: true,
			schema: { type: "object", properties: { content: { type: "string" }, isRequestingUserInput: { type: ["boolean", "null"] }, summary: { type: "string" } }, required: ["content", "summary", "isRequestingUserInput"], additionalProperties: false },
		},
	},
	server_tools: [{ type: "image_generator" }, { type: "file_generator" }],
	stream: true,
	...extra,
});
