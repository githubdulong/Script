import assert from "node:assert/strict";
import { test } from "node:test";
import { secondsLeft } from "../src/budget.mjs";

test("secondsLeft：刚开始是全部时间，用掉一半剩一半，超时之后是负数；毫秒向下取整", () => {
	assert.equal(secondsLeft(1000, 60, 1000), 60);
	assert.equal(secondsLeft(1000, 60, 31_000), 30);
	assert.equal(secondsLeft(1000, 60, 31_001), 29);
	assert.equal(secondsLeft(1000, 60, 61_000), 0);
	assert.equal(secondsLeft(1000, 60, 100_000), -39);
});
