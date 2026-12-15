/**
 * 字节与 base64、图片格式识别。不依赖 atob / btoa / Buffer / TextDecoder，Surge 的各个脚本引擎里都能用。
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** 字符 → 6 位数值；同时接受 URL 安全写法的 - 和 _。不是 base64 的字符（空白、换行、= 补位）是 255 */
const LOOKUP = (() => {
	const table = new Uint8Array(128).fill(255);
	for (let i = 0; i < ALPHABET.length; i++) table[ALPHABET.charCodeAt(i)] = i;
	table[45] = 62;
	table[95] = 63;
	return table;
})();

/** 一个字符的 6 位数值；不是 base64 字符（含非 ASCII）时是 255 */
const sextet = code => (code < 128 ? LOOKUP[code] : 255);

/**
 * 字节 → base64 文本。
 * @param {Uint8Array} bytes 原始字节
 * @returns {string} 带 = 补位的 base64
 */
export function bytesToBase64(bytes) {
	const parts = [];
	const total = bytes.length;
	// 每 3000 字节攒一段再拼接，避免一个字符一个字符地拼超长字符串
	for (let start = 0; start < total; start += 3000) {
		let piece = "";
		const end = Math.min(start + 3000, total);
		for (let i = start; i < end; i += 3) {
			const a = bytes[i];
			const b = i + 1 < total ? bytes[i + 1] : 0;
			const c = i + 2 < total ? bytes[i + 2] : 0;
			piece += ALPHABET[a >> 2] + ALPHABET[((a & 3) << 4) | (b >> 4)] + (i + 1 < total ? ALPHABET[((b & 15) << 2) | (c >> 6)] : "=") + (i + 2 < total ? ALPHABET[c & 63] : "=");
		}
		parts.push(piece);
	}
	return parts.join("");
}

/**
 * base64 文本 → 字节。空白、换行、= 补位都会被忽略，也接受 URL 安全写法。
 * 边读边跳过，不先生成一份清洗过的长字符串：几 MB 的图片多一份拷贝，手机上的脚本内存就吃紧了。
 * @param {string} text base64 文本
 * @returns {Uint8Array} 解码后的字节
 */
export function base64ToBytes(text) {
	let valid = 0;
	for (let i = 0; i < text.length; i++) if (sextet(text.charCodeAt(i)) !== 255) valid++;
	const out = new Uint8Array(Math.floor((valid * 3) / 4));
	let written = 0;
	let buffer = 0;
	let bits = 0;
	for (let i = 0; i < text.length; i++) {
		const value = sextet(text.charCodeAt(i));
		if (value === 255) continue;
		buffer = (buffer << 6) | value;
		bits += 6;
		if (bits >= 8) {
			bits -= 8;
			out[written++] = (buffer >> bits) & 0xff;
			buffer &= (1 << bits) - 1;
		}
	}
	return out;
}

/**
 * 随机的十六进制字符串，用作各种 ID。不涉及安全，所以直接用 Math.random。
 * @param {number} length 字符数
 * @returns {string} 小写十六进制
 */
export const randomHex = length => Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join("");

/** 图片格式 → 文件扩展名 */
const EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/**
 * 看字节头识别图片格式，并读出宽高（Siri 要用它来排版）。
 * 支持 PNG、JPEG、WebP；认不出来时按 PNG、1024×1024 处理。
 * @param {Uint8Array} bytes 图片字节
 * @returns {{mime:string,ext:string,width:number,height:number,known:boolean}} 格式信息；known 为 false 表示没认出来
 */
export function describeImage(bytes) {
	const be32 = i => ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
	const be16 = i => (bytes[i] << 8) | bytes[i + 1];
	const le16 = i => bytes[i] | (bytes[i + 1] << 8);
	const le24 = i => bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16);
	const ascii = (i, length) => String.fromCharCode(...bytes.subarray(i, i + length));
	const result = (mime, width, height) => ({ mime, ext: EXTENSIONS[mime], width, height, known: true });

	// PNG：8 字节签名，宽高在 IHDR 里
	if (bytes.length >= 24 && bytes[0] === 0x89 && ascii(1, 3) === "PNG") return result("image/png", be32(16), be32(20));

	// JPEG：FF D8 开头，逐段找 SOF 标记（C0~CF，去掉 C4 / C8 / CC）
	if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
		let i = 2;
		while (i + 9 < bytes.length) {
			if (bytes[i] !== 0xff) {
				i++;
				continue;
			}
			const marker = bytes[i + 1];
			if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return result("image/jpeg", be16(i + 7), be16(i + 5));
			i += marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) ? 2 : 2 + be16(i + 2);
		}
		return result("image/jpeg", 1024, 1024);
	}

	// WebP：RIFF....WEBP，后面是 VP8X / VP8L / VP8 三种之一
	if (bytes.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
		const kind = ascii(12, 4);
		if (kind === "VP8X") return result("image/webp", 1 + le24(24), 1 + le24(27));
		if (kind === "VP8L") return result("image/webp", 1 + (((bytes[22] & 0x3f) << 8) | bytes[21]), 1 + (((bytes[24] & 0x0f) << 10) | (bytes[23] << 2) | ((bytes[22] & 0xc0) >> 6)));
		if (kind === "VP8 ") return result("image/webp", le16(26) & 0x3fff, le16(28) & 0x3fff);
		return result("image/webp", 1024, 1024);
	}

	return { mime: "image/png", ext: "png", width: 1024, height: 1024, known: false };
}
