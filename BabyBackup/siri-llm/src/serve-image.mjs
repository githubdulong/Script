import { base64ToBytes } from "./bytes.mjs";
import { complete, log, setLogLevel } from "./log.mjs";
import { loadArgs } from "./settings.mjs";
import { loadImage } from "./state.mjs";

/** 返回给 Surge 的 404 内容（binary-body-mode 下响应体要是字节） */
const NOT_FOUND = Uint8Array.from("Not Found", char => char.charCodeAt(0));

/**
 * http-request 脚本入口：Siri 来取我们生成的图片时，直接把存在本地的图片返回给它，不访问外网。
 * @returns {void}
 */
export function run() {
	try {
		setLogLevel(loadArgs().LogLevel);
		const id = /\/([0-9a-f]+)\.(?:png|jpg|webp)(?:\?.*)?$/.exec(globalThis.$request?.url ?? "")?.[1];
		const image = id ? loadImage(id) : null;
		if (!image) {
			log.warn(`本地没有这张图片：${id ?? "地址格式不对"}`);
			return complete({ response: { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" }, body: NOT_FOUND } });
		}
		const bytes = base64ToBytes(image.b64);
		log.info(`返回本地图片 ${id} · ${bytes.length} 字节`);
		complete({ response: { status: 200, headers: { "Content-Type": image.mime, "Cache-Control": "public, max-age=86400" }, body: bytes } });
	} catch (error) {
		log.error(error?.message ?? error);
		complete({});
	}
}
