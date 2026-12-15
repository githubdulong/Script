import assert from "node:assert/strict";
import { test } from "node:test";
import { base64ToBytes, bytesToBase64, describeImage, randomHex } from "../src/bytes.mjs";
import { fakeJpeg, fakePng, fakeWebp } from "./helpers.mjs";

test("base64：各种长度（含补位、跨 3000 字节分段）的编码与 Node 的 Buffer 一致，且能还原", () => {
	for (const length of [0, 1, 2, 3, 4, 5, 100, 2999, 3000, 3001, 3002, 3003, 7000]) {
		const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + 11) & 255);
		const expected = Buffer.from(bytes).toString("base64");
		assert.equal(bytesToBase64(bytes), expected, `编码 ${length} 字节`);
		assert.deepEqual([...base64ToBytes(expected)], [...bytes], `还原 ${length} 字节`);
	}
});

test("base64ToBytes：容忍换行、缺少补位、URL 安全写法", () => {
	const bytes = Uint8Array.from([251, 255, 254, 1, 2, 3, 4]);
	const standard = Buffer.from(bytes).toString("base64");
	assert.deepEqual([...base64ToBytes(`${standard.slice(0, 4)}\r\n${standard.slice(4)}`)], [...bytes]);
	assert.deepEqual([...base64ToBytes(standard.replace(/=+$/, ""))], [...bytes]);
	assert.deepEqual([...base64ToBytes(Buffer.from(bytes).toString("base64url"))], [...bytes]);
});

test("base64ToBytes：夹着空白、换行、多余的补位和非 ASCII 字符也能还原；结果的缓冲区不多不少", () => {
	for (const length of [0, 1, 2, 3, 4, 5, 76, 77, 1000, 4097]) {
		const bytes = Uint8Array.from({ length }, (_, i) => (i * 131 + 7) & 255);
		const noisy = Buffer.from(bytes)
			.toString("base64")
			.replace(/(.{7})/g, "$1 \r\n\t中é\u{20bb7}");
		const out = base64ToBytes(`  ${noisy}=\n=`);
		assert.deepEqual([...out], [...bytes], `${length} 字节`);
		assert.equal(out.buffer.byteLength, length, `${length} 字节的缓冲区大小`);
	}
});

test("describeImage：PNG / JPEG / WebP（三种编码）的格式与宽高", () => {
	assert.deepEqual(describeImage(fakePng(1024, 768, 10)), { mime: "image/png", ext: "png", width: 1024, height: 768, known: true });
	assert.deepEqual(describeImage(fakeJpeg(640, 1136)), { mime: "image/jpeg", ext: "jpg", width: 640, height: 1136, known: true });
	for (const kind of ["VP8X", "VP8L", "VP8 "]) {
		assert.deepEqual(describeImage(fakeWebp(kind, 1536, 1024)), { mime: "image/webp", ext: "webp", width: 1536, height: 1024, known: true }, kind);
	}
});

test("describeImage：JPEG 前面有别的段（如 EXIF）也能找到尺寸；认不出的格式按 PNG 1024 处理并标记 known=false", () => {
	const app1 = [0xff, 0xe1, 0, 6, 1, 2, 3, 4];
	const jpeg = fakeJpeg(800, 600);
	const withExif = Uint8Array.from([...jpeg.slice(0, 2), ...app1, ...jpeg.slice(2)]);
	assert.deepEqual([describeImage(withExif).width, describeImage(withExif).height], [800, 600]);
	assert.deepEqual(describeImage(Uint8Array.from([1, 2, 3, 4, 5])), { mime: "image/png", ext: "png", width: 1024, height: 1024, known: false });
});

test("randomHex：长度和字符集", () => {
	assert.match(randomHex(32), /^[0-9a-f]{32}$/);
	assert.notEqual(randomHex(32), randomHex(32));
});
