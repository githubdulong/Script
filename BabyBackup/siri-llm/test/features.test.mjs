import assert from "node:assert/strict";
import { test } from "node:test";
import { FEATURES, FEATURE_NAMES, describeFeatures, identifyFeature, isEnabled } from "../src/features.mjs";
import { headerOf } from "../src/headers.mjs";

/** 三种功能真实的 User-Agent（来自抓包） */
const SIRI = "Siri (iPhone - Version 27.3.0)";
const WRITING = "WritingTools (iPhone - Version 27.3.0)";
const VISION = "VisualIntelligence (iPhone - Version 27.3.0)";

const withGroup = id => ({ configuration: { response_configuration_group_id: id } });

test("identifyFeature：按 User-Agent 的开头认，版本号不管", () => {
	assert.equal(identifyFeature(SIRI), "chat");
	assert.equal(identifyFeature(WRITING), "compose");
	assert.equal(identifyFeature(VISION), "vision");
	assert.equal(identifyFeature("Siri (iPhone - Version 27.4.1)"), "chat");
	assert.equal(identifyFeature("WritingTools (iPad - Version 28.0.0)"), "compose");
	assert.equal(identifyFeature("visualintelligence"), "vision", "不分大小写");
	assert.equal(identifyFeature("writingtools (iphone)"), "compose", "写作工具也不分大小写");
	assert.equal(identifyFeature(`  ${WRITING}  `), "compose", "前后的空白不管");
});

test("identifyFeature：User-Agent 认不出来时，再看请求体里的 group id（真实抓包里的三个）", () => {
	assert.equal(identifyFeature("", withGroup("siri.multimodal.noRTI")), "chat");
	assert.equal(identifyFeature("", withGroup("compose_none")), "compose");
	assert.equal(identifyFeature("", withGroup("siri.visualIntelligenceCamera")), "vision", "视觉智能的 group id 也以 siri. 开头，但要认成视觉智能");
	assert.equal(identifyFeature("Mozilla/5.0", withGroup("compose_formal")), "compose");
	assert.equal(identifyFeature(undefined, withGroup("COMPOSE_none")), "compose");
});

test("identifyFeature：User-Agent 优先；什么都认不出就按 Siri 对话（和只有这一种请求时一样）", () => {
	assert.equal(identifyFeature(VISION, withGroup("compose_none")), "vision", "User-Agent 说的算");
	for (const [agent, body] of [["", undefined], [undefined, null], ["curl/8.0", {}], ["Safari", withGroup("something.else")], [null, withGroup(7)], ["SiriFoo", withGroup("")]]) {
		assert.equal(identifyFeature(agent, body), "chat", JSON.stringify([agent, body]));
	}
	assert.equal(identifyFeature("SiriusXM"), "chat", "只认「Siri」这个完整的词开头，其余也是退回 Siri 对话");
});

test("isEnabled：默认全部打开；只有明确填 0 才算关闭", () => {
	for (const { id } of FEATURES) assert.equal(isEnabled({}, id), true, id);
	assert.equal(isEnabled({ EnableChat: "0" }, "chat"), false);
	assert.equal(isEnabled({ EnableChat: "0" }, "compose"), true, "每一项各管各的");
	for (const value of ["1", "", "yes", "true", "关闭", undefined]) assert.equal(isEnabled({ EnableVision: value }, "vision"), true, String(value));
	assert.equal(isEnabled({ EnableCompose: "0", EnableVision: "0", EnableAccount: "0" }, "account"), false);
	assert.equal(isEnabled({}, "不存在的功能"), true, "不认识的功能当作打开，不会因为查不到就把请求吞掉");
});

test("接管项的清单：每一项有名字、参数名、说明、识别依据；顺序是视觉智能 → 写作工具 → Siri 对话 → 账号名", () => {
	assert.deepEqual(
		FEATURES.map(item => item.id),
		["vision", "compose", "chat", "account"],
	);
	assert.deepEqual(FEATURE_NAMES, { vision: "视觉智能", compose: "写作工具", chat: "Siri 对话", account: "设置页账号名" });
	for (const feature of FEATURES) {
		assert.match(feature.arg, /^Enable[A-Za-z]+$/, feature.id);
		assert.ok(feature.summary && feature.on.startsWith("打开：") && feature.off.startsWith("关闭："), feature.id);
	}
	assert.equal(new Set(FEATURES.map(item => item.arg)).size, FEATURES.length, "参数名不能重复");
});

test("describeFeatures：给设置面板的清单，带上现在开没开；账号名没有 User-Agent，识别依据写的是接口", () => {
	const list = describeFeatures({ EnableCompose: "0" });
	assert.deepEqual(
		list.map(item => [item.id, item.enabled]),
		[
			["vision", true],
			["compose", false],
			["chat", true],
			["account", true],
		],
	);
	assert.equal(list.find(item => item.id === "chat").basis, "请求的 User-Agent 以 Siri 开头");
	assert.equal(list.find(item => item.id === "vision").basis, "请求的 User-Agent 以 VisualIntelligence 开头");
	assert.equal(list.find(item => item.id === "account").basis, "请求账号信息的接口");
	assert.deepEqual(Object.keys(list[0]).sort(), ["arg", "basis", "enabled", "id", "name", "off", "on", "summary"]);
});

test("headerOf：请求头的名字不区分大小写（HTTP/2 是小写，HTTP/1.1 可能带大写）；没有时是空字符串", () => {
	assert.equal(headerOf({ "user-agent": "A" }, "User-Agent"), "A");
	assert.equal(headerOf({ "User-Agent": "B" }, "user-agent"), "B");
	assert.equal(headerOf({ "USER-AGENT": "C" }, "user-agent"), "C");
	assert.equal(headerOf({}, "user-agent"), "");
	assert.equal(headerOf(undefined, "user-agent"), "");
	assert.equal(headerOf(null, "user-agent"), "");
	assert.equal(headerOf({ "x-n": 5 }, "x-n"), "5");
});
