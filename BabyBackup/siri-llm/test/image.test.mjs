import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { bytesToBase64 } from "../src/bytes.mjs";
import { IMAGE_HOST, IMAGE_PATH } from "../src/constants.mjs";
import { MAX_IMAGE_BYTES, buildImageRequest, generateImage, inspectImage, parseImageResponse, publishImage } from "../src/image.mjs";
import { loadImage } from "../src/state.mjs";
import { fakeJpeg, fakePng, startFakeProvider } from "./helpers.mjs";

const imageCfg = (baseURL, extra = {}) => ({ ok: true, provider: "relay", label: "中转", baseURL, key: "k-img", model: "img-1", extra });
const storedKeys = () => [...surge.store.keys()].filter(key => key.startsWith("SiriLLMImage_"));

test("buildImageRequest：地址、认证头、请求体（附带各家要求的额外参数）；没有密钥时不发认证头", () => {
	const req = buildImageRequest({ baseURL: "https://api.openai.com/v1/", key: "sk-1", model: "gpt-image-1", extra: { output_format: "jpeg" } }, "a baby penguin");
	assert.equal(req.url, "https://api.openai.com/v1/images/generations");
	assert.equal(req.headers.Authorization, "Bearer sk-1");
	assert.deepEqual(JSON.parse(req.body), { model: "gpt-image-1", prompt: "a baby penguin", output_format: "jpeg" });
	assert.ok(!("Authorization" in buildImageRequest({ baseURL: "https://a.com/v1", key: "", model: "m", extra: {} }, "p").headers));
});

test("parseImageResponse：base64、网址、硅基流动的 images[]、另一种 b64 字段", () => {
	assert.deepEqual(parseImageResponse(200, JSON.stringify({ data: [{ b64_json: "QUJD" }] })), { b64: "QUJD" });
	assert.deepEqual(parseImageResponse(200, JSON.stringify({ data: [{ url: "https://x.test/a.png", revised_prompt: "p" }] })), { url: "https://x.test/a.png" });
	assert.deepEqual(parseImageResponse(200, JSON.stringify({ images: [{ url: "https://x.test/b.png" }] })), { url: "https://x.test/b.png" });
	assert.deepEqual(parseImageResponse(200, JSON.stringify({ data: [{ b64: "QUJD" }] })), { b64: "QUJD" });
	assert.deepEqual(parseImageResponse(200, JSON.stringify({ candidates: [{ content: { parts: [{ text: "ok" }, { inlineData: { mimeType: "image/png", data: "QUJD" } }] } }] })), { b64: "QUJD" });
	assert.deepEqual(parseImageResponse(200, JSON.stringify({ candidates: [{ content: { parts: [{ inline_data: { mime_type: "image/png", data: "QUJD" } }] } }] })), { b64: "QUJD" });
});

test("buildImageRequest：Gemini 原生生图模型走 generateContent（x-goog-api-key），Imagen 仍走 OpenAI 兼容层", () => {
	const nativeReq = buildImageRequest({ provider: "gemini", baseURL: "https://generativelanguage.googleapis.com/v1beta/openai", key: "AIza-1", model: "gemini-nano-banana-3", extra: {} }, "a cat");
	assert.equal(nativeReq.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent");
	assert.equal(nativeReq.headers["x-goog-api-key"], "AIza-1");
	assert.equal(nativeReq.headers.Authorization, undefined);
	assert.deepEqual(JSON.parse(nativeReq.body), { contents: [{ parts: [{ text: "a cat" }] }], generationConfig: { responseModalities: ["IMAGE"] } });

	const imagenReq = buildImageRequest({ provider: "gemini", baseURL: "https://generativelanguage.googleapis.com/v1beta/openai", key: "AIza-1", model: "imagen-3.0-generate-002", extra: { response_format: "b64_json" } }, "a cat");
	assert.equal(imagenReq.url, "https://generativelanguage.googleapis.com/v1beta/openai/images/generations");
	assert.equal(imagenReq.headers.Authorization, "Bearer AIza-1");
	assert.deepEqual(JSON.parse(imagenReq.body), { model: "imagen-3.0-generate-002", prompt: "a cat", response_format: "b64_json" });
});

test("parseImageResponse：各种出错情形都给出中文原因", () => {
	assert.throws(() => parseImageResponse(401, JSON.stringify({ error: { message: "invalid key" } })), /上游返回 401：invalid key/);
	assert.throws(() => parseImageResponse(200, JSON.stringify({ error: { message: "内容被拦截" } })), /上游报错：内容被拦截/);
	assert.throws(() => parseImageResponse(200, JSON.stringify({ data: [] })), /上游没有返回图片/);
	assert.throws(() => parseImageResponse(200, JSON.stringify({ data: [{ b64_json: "" }] })), /上游没有返回图片/);
	assert.throws(() => parseImageResponse(200, "<html>"), /上游返回的不是 JSON/);
	assert.throws(() => parseImageResponse(200, "", "application/octet-stream"), /上游返回 200，但内容是空的（Content-Type: application\/octet-stream）/);
	assert.throws(() => parseImageResponse(204, ""), /上游返回 204，但内容是空的。/);
});

test("generateImage：上游返回 200 但内容是空的（被防护拦了），报错里带状态码和 Content-Type", async t => {
	const up = await startFakeProvider({ image: () => ({ bytes: new Uint8Array(0), type: "application/octet-stream" }) });
	t.after(() => up.close());
	surge.reset();
	await assert.rejects(generateImage(imageCfg(`${up.url}/v1`), "p", { timeout: 5 }), /上游返回 200，但内容是空的（Content-Type: application\/octet-stream）。可能是这个入口没开放这个接口/);
});

test("generateImage：上游直接给 base64", async t => {
	const png = fakePng(640, 480, 50);
	const up = await startFakeProvider({ image: () => ({ body: { data: [{ b64_json: bytesToBase64(png) }] } }) });
	t.after(() => up.close());
	surge.reset();
	const bytes = await generateImage(imageCfg(`${up.url}/v1`, { b: 1 }), "a penguin", { timeout: 5, policy: "代理组" });
	assert.deepEqual([...bytes], [...png]);
	assert.equal(up.requests[0].url, "/v1/images/generations");
	assert.deepEqual(up.requests[0].body, { model: "img-1", prompt: "a penguin", b: 1 });
	assert.equal(surge.calls[0].policy, "代理组");
});

test("generateImage：上游给的是网址，就再下载一次（二进制模式）", async t => {
	const jpeg = fakeJpeg(512, 512);
	const holder = {};
	const up = await startFakeProvider({
		image: () => ({ body: { data: [{ url: `${holder.url}/files/a.jpg` }] } }),
		file: () => ({ bytes: jpeg, type: "image/jpeg" }),
	});
	holder.url = up.url;
	t.after(() => up.close());
	surge.reset();
	const bytes = await generateImage(imageCfg(`${up.url}/v1`), "p", { timeout: 5 });
	assert.deepEqual([...bytes], [...jpeg]);
	const download = surge.calls.at(-1);
	assert.deepEqual([download.method, download["binary-mode"], download.headers.Accept], ["GET", true, "image/*"]);
});

test("generateImage：下载失败、上游报错、连不上、返回空图片都抛出中文信息", async t => {
	const holder = {};
	const up = await startFakeProvider({ image: () => ({ body: { data: [{ url: `${holder.url}/files/missing.png` }] } }), file: () => ({ status: 404, body: {} }) });
	holder.url = up.url;
	const bad = await startFakeProvider({ image: () => ({ status: 401, body: { error: { message: "密钥无效" } } }) });
	const empty = await startFakeProvider({ image: () => ({ body: { data: [{ b64_json: "=" }] } }) });
	t.after(() => Promise.all([up.close(), bad.close(), empty.close()]));
	surge.reset();
	await assert.rejects(generateImage(imageCfg(`${up.url}/v1`), "p", { timeout: 5 }), /下载图片失败：HTTP 404/);
	await assert.rejects(generateImage(imageCfg(`${bad.url}/v1`), "p", { timeout: 5 }), /上游返回 401：密钥无效/);
	await assert.rejects(generateImage(imageCfg(`${empty.url}/v1`), "p", { timeout: 5 }), /返回的图片是空的/);
	await assert.rejects(generateImage(imageCfg("http://127.0.0.1:1/v1"), "p", { timeout: 5 }), /连不上画图服务/);
});

test("publishImage：存进本地存储，地址在千问图片的主机名下，尺寸来自图片本身", () => {
	surge.reset();
	const png = publishImage(fakePng(800, 600));
	assert.match(png.url, new RegExp(`^https://${IMAGE_HOST.replaceAll(".", "\\.")}${IMAGE_PATH}[0-9a-f]{32}\\.png$`));
	assert.deepEqual([png.width, png.height], [800, 600]);
	const id = /([0-9a-f]{32})\.png$/.exec(png.url)[1];
	const saved = JSON.parse(surge.store.get(`SiriLLMImage_${id}`));
	assert.equal(saved.mime, "image/png");
	assert.equal(saved.b64, bytesToBase64(fakePng(800, 600)));

	const jpg = publishImage(fakeJpeg(300, 200));
	assert.match(jpg.url, /\.jpg$/);
	assert.deepEqual([jpg.width, jpg.height], [300, 200]);
});

test("publishImage：认不出的格式、太大的图片都会拒绝，且不留下数据", () => {
	surge.reset();
	assert.throws(() => publishImage(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8])), /格式不支持/);
	assert.throws(() => publishImage(new Uint8Array(MAX_IMAGE_BYTES + 1)), /图片太大（9\.1 MB），超过了本地能存的 9\.0 MB/);
	assert.deepEqual(storedKeys(), []);
});

test("publishImage：只保留最新的 5 张，旧的被删掉", () => {
	surge.reset();
	const ids = Array.from({ length: 7 }, (_, i) => /([0-9a-f]{32})\.png$/.exec(publishImage(fakePng(100 + i, 100)).url)[1]);
	assert.equal(storedKeys().length, 5);
	assert.deepEqual(storedKeys().sort(), ids.slice(2).map(id => `SiriLLMImage_${id}`).sort());
	assert.deepEqual(JSON.parse(surge.store.get("SiriLLM")).images, ids.slice(2).map(id => ({ id, n: 1 })));
});

test("publishImage：超过一块的大图分块存，上限那么大的图也存得下，取回来一字节不差", () => {
	surge.reset();
	const big = fakePng(4000, 3000, 3_000_000);
	const id = /([0-9a-f]{32})\.png$/.exec(publishImage(big).url)[1];
	assert.deepEqual(storedKeys().sort(), [`SiriLLMImage_${id}`, `SiriLLMImage_${id}_1`], "3 MB 的图以前会被拒绝");
	assert.equal(loadImage(id).b64, bytesToBase64(big));

	surge.reset();
	const max = fakePng(8000, 8000, MAX_IMAGE_BYTES - 33);
	assert.equal(max.length, MAX_IMAGE_BYTES);
	const maxId = /([0-9a-f]{32})\.png$/.exec(publishImage(max).url)[1];
	assert.equal(storedKeys().length, 4);
	assert.equal(loadImage(maxId).b64, bytesToBase64(max));
});

test("设置面板里写的图片大小上限，和代码里的一致", () => {
	assert.ok(readFileSync(new URL("../src/web-client.mjs", import.meta.url), "utf8").includes(`图片要小于 ${MAX_IMAGE_BYTES / 1e6} MB`));
});

test("inspectImage：给出格式和尺寸；太大、认不出格式时抛出和发布图片时一样的说明，而且不存任何东西", () => {
	surge.reset();
	assert.deepEqual(inspectImage(fakePng(640, 480)), { mime: "image/png", ext: "png", width: 640, height: 480, known: true });
	assert.deepEqual(inspectImage(fakeJpeg(800, 600)), { mime: "image/jpeg", ext: "jpg", width: 800, height: 600, known: true });
	assert.throws(() => inspectImage(fakePng(8, 8, MAX_IMAGE_BYTES)), /图片太大（9\.1 MB），超过了本地能存的 9\.0 MB/);
	assert.throws(() => inspectImage(Uint8Array.from([1, 2, 3])), /图片格式不支持/);
	assert.equal(storedKeys().length, 0);
	assert.equal(surge.store.has("SiriLLM"), false);
});

test("generateImage：遇到 Read stream EOF 自动重试一次；下载图片时扣减已耗用的时间", async t => {
	const originalPost = globalThis.$httpClient.post;
	const originalGet = globalThis.$httpClient.get;
	t.after(() => {
		globalThis.$httpClient.post = originalPost;
		globalThis.$httpClient.get = originalGet;
	});
	const png = fakePng(64, 64);
	let postCount = 0;
	let downloadTimeout = 0;
	globalThis.$httpClient.post = (_opts, cb) => {
		postCount++;
		if (postCount === 1) return cb("Read stream EOF");
		setTimeout(() => cb(null, { status: 200, headers: { "content-type": "application/json" } }, JSON.stringify({ data: [{ url: `https://${IMAGE_HOST}/a.png` }] })), 1100);
	};
	globalThis.$httpClient.get = (opts, cb) => {
		downloadTimeout = opts.timeout;
		cb(null, { status: 200, headers: { "content-type": "image/png" } }, png);
	};
	const bytes = await generateImage(imageCfg("/v1"), "p", { timeout: 30 });
	assert.equal(postCount, 2);
	assert.ok(downloadTimeout <= 28 && downloadTimeout >= 25, `下载超时应扣除生图已耗秒数：${downloadTimeout}`);
	assert.deepEqual([...bytes], [...png]);
});
