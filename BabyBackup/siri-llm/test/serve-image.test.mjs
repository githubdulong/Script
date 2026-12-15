import assert from "node:assert/strict";
import { test } from "node:test";
import { setInput, surge } from "./surge-global.mjs";
import { IMAGE_HOST, IMAGE_PATH } from "../src/constants.mjs";
import { publishImage } from "../src/image.mjs";
import { run } from "../src/serve-image.mjs";
import { argString, fakeJpeg, fakePng } from "./helpers.mjs";

/** 触发一次图片脚本，返回 $done 的参数 */
async function fetchImage(url) {
	surge.done.length = 0;
	setInput({ url, argument: argString({ LogLevel: "WARN" }) });
	await run();
	assert.equal(surge.done.length, 1, "$done 必须恰好调用一次");
	return surge.done[0].response;
}

test("取回之前存好的图片：状态 200、格式正确、内容一字节不差、带缓存头", async () => {
	surge.reset();
	for (const bytes of [fakePng(800, 600, 2000), fakeJpeg(300, 200)]) {
		const { url } = publishImage(bytes);
		const response = await fetchImage(url);
		assert.equal(response.status, 200);
		assert.equal(response.headers["Content-Type"], bytes[0] === 0x89 ? "image/png" : "image/jpeg");
		assert.match(response.headers["Cache-Control"], /max-age/);
		assert.ok(ArrayBuffer.isView(response.body), "响应体要是字节");
		assert.deepEqual([...response.body], [...bytes]);
	}
	assert.equal(surge.calls.length, 0, "全程没有访问网络");
});

test("地址后面带查询参数也能取到", async () => {
	surge.reset();
	const bytes = fakePng(10, 10);
	const { url } = publishImage(bytes);
	assert.deepEqual([...(await fetchImage(`${url}?Expires=1&Signature=abc`)).body], [...bytes]);
});

test("没有这张图（或地址不对）：返回 404，而不是报错", async () => {
	surge.reset();
	for (const url of [`https://${IMAGE_HOST}${IMAGE_PATH}${"0".repeat(32)}.png`, `https://${IMAGE_HOST}${IMAGE_PATH}不是id.png`, `https://${IMAGE_HOST}/`]) {
		const response = await fetchImage(url);
		assert.equal(response.status, 404, url);
		assert.ok(ArrayBuffer.isView(response.body));
		assert.equal(String.fromCharCode(...response.body), "Not Found");
	}
});

test("存储里的内容坏了：也是 404", async () => {
	surge.reset();
	const id = "a".repeat(32);
	surge.store.set(`SiriLLMImage_${id}`, "不是 JSON");
	assert.equal((await fetchImage(`https://${IMAGE_HOST}${IMAGE_PATH}${id}.png`)).status, 404);
	surge.store.set(`SiriLLMImage_${id}`, JSON.stringify({ mime: "image/png" }));
	assert.equal((await fetchImage(`https://${IMAGE_HOST}${IMAGE_PATH}${id}.png`)).status, 404);
});

test("分块存的大图：取回来一字节不差；缺了一块就是 404", async () => {
	surge.reset();
	const bytes = fakePng(4000, 3000, 7_000_000);
	for (let i = 33; i < bytes.length; i++) bytes[i] = (i * 31 + 7) & 255;
	const { url } = publishImage(bytes);
	const response = await fetchImage(url);
	assert.equal(response.status, 200);
	assert.ok(Buffer.from(response.body).equals(Buffer.from(bytes)));
	surge.store.delete(`SiriLLMImage_${/([0-9a-f]{32})\.png$/.exec(url)[1]}_3`);
	assert.equal((await fetchImage(url)).status, 404);
});

test("被淘汰的旧图片取不到，最新的还在", async () => {
	surge.reset();
	const urls = Array.from({ length: 6 }, (_, i) => publishImage(fakePng(100 + i, 50)).url);
	assert.equal((await fetchImage(urls[0])).status, 404);
	assert.equal((await fetchImage(urls[5])).status, 200);
});
