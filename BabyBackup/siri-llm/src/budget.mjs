/**
 * 还剩多少秒。一次问话里可能要依次做好几件事（问模型 → 画图），它们共用「最多等多少秒」这一个额度。
 * @param {number} started 开始时间（毫秒时间戳）
 * @param {number} timeout 总共允许的秒数
 * @param {number} [now] 当前时间（毫秒时间戳），测试时可以传入
 * @returns {number} 剩余的整数秒，时间用完后是 0 或负数
 */
export const secondsLeft = (started, timeout, now = Date.now()) => Math.floor((started + timeout * 1000 - now) / 1000);
