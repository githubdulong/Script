import assert from "node:assert/strict";
import { test } from "node:test";
import { describeNow, lunarDayName } from "../src/now.mjs";

/** 这台机器的 Node 带不带中国农历（带完整 ICU 才有）。没有的话，依赖农历结果的测试会被跳过 */
const HAS_LUNAR = new Intl.DateTimeFormat("zh-CN-u-ca-chinese").resolvedOptions().calendar === "chinese";
const lunar = { skip: !HAS_LUNAR && "这个 Node 没有中国农历数据" };

test("describeNow：日期、星期、时间（时分补零），时区偏移，句号结尾", () => {
	const text = describeNow(new Date(2026, 0, 5, 0, 7));
	assert.match(text, /^当前时间：2026年1月5日 星期一 00:07（UTC[+-]\d+(?::\d{2})?/);
	assert.ok(text.endsWith("。"));
	// UTC 偏移与这台机器的时区一致（只在整点时区下检查）
	const total = -new Date(2026, 0, 5).getTimezoneOffset();
	if (total % 60 === 0) assert.ok(text.includes(`UTC${total >= 0 ? "+" : "-"}${Math.abs(total) / 60}`), text);
});

test("describeNow：一周七天的星期都对", () => {
	// 2026-11-01 是星期日
	const names = Array.from({ length: 7 }, (_, i) => /星期(.) /.exec(describeNow(new Date(2026, 10, 1 + i, 12, 0)))[1]);
	assert.deepEqual(names, ["日", "一", "二", "三", "四", "五", "六"]);
});

test("describeNow：带上农历（含闰月、除夕、春节）", lunar, () => {
	assert.ok(describeNow(new Date(2026, 10, 5, 8, 22)).endsWith("，农历丙午年九月廿七。"));
	assert.match(describeNow(new Date(2026, 1, 17, 12)), /农历丙午年正月初一。$/);
	assert.match(describeNow(new Date(2026, 1, 16, 12)), /农历乙巳年腊月廿九。$/);
	assert.match(describeNow(new Date(2025, 7, 10, 12)), /农历乙巳年闰六月十七。$/);
});

test("describeNow：带上时区名（来自系统）", () => {
	const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	assert.ok(describeNow(new Date(2026, 10, 5, 8, 22)).includes(`，${zone}）`));
});

test("describeNow：环境里没有 Intl 时，只是少了时区名和农历，其余照常", () => {
	const text = describeNow(new Date(2026, 10, 5, 8, 22), null);
	assert.match(text, /^当前时间：2026年11月5日 星期四 08:22（UTC[+-]\d+(?::\d{2})?）。$/);
});

test("describeNow：Intl 不支持中国农历时，不会拿公历日期冒充农历", () => {
	// 模拟「请求了农历，却悄悄退回成公历」的环境
	const gregorian = {
		DateTimeFormat: function DateTimeFormat() {
			return {
				resolvedOptions: () => ({ calendar: "gregory", timeZone: "Asia/Shanghai" }),
				formatToParts: () => [
					{ type: "year", value: "2026" },
					{ type: "month", value: "11月" },
					{ type: "day", value: "5" },
				],
			};
		},
	};
	const text = describeNow(new Date(2026, 10, 5, 8, 22), gregorian);
	assert.ok(!text.includes("农历"), text);
	assert.ok(text.includes("，Asia/Shanghai）"), text);
});

test("describeNow：Intl 出错时也不会抛出", () => {
	const broken = {
		DateTimeFormat() {
			throw new Error("不支持");
		},
	};
	assert.match(describeNow(new Date(2026, 10, 5, 8, 22), broken), /^当前时间：2026年11月5日 星期四 08:22（UTC[+-]\d+(?::\d{2})?）。$/);
});

test("describeNow：不传参数就取现在", () => {
	assert.match(describeNow(), /^当前时间：\d{4}年\d{1,2}月\d{1,2}日 星期[日一二三四五六] \d{2}:\d{2}（UTC[+-]\d+/);
});

test("lunarDayName：初一到三十的叫法", () => {
	assert.deepEqual(
		Array.from({ length: 30 }, (_, i) => lunarDayName(i + 1)),
		[
			"初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
			"十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
			"廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十",
		],
	);
});

test("describeNow：声称是农历、却拿不到年份名（输出残缺）时，也不显示农历", () => {
	const partial = {
		DateTimeFormat: function DateTimeFormat() {
			return {
				resolvedOptions: () => ({ calendar: "chinese", timeZone: "Asia/Shanghai" }),
				formatToParts: () => [
					{ type: "month", value: "九月" },
					{ type: "day", value: "27" },
				],
			};
		},
	};
	const text = describeNow(new Date(2026, 10, 5, 8, 22), partial);
	assert.ok(!text.includes("农历"), text);
	assert.ok(text.includes("，Asia/Shanghai）"), text);
});
