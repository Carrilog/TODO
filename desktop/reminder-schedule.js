// 提醒的排期：纯函数，不依赖 Electron，可以在 Node 里直接测试。
'use strict';

const MINUTE = 60_000;
const INTERVAL = 15 * MINUTE; // 每 15 分钟看一眼
const SNOOZE = 60 * MINUTE; // “1 小时后再提醒”

/** 今天结束的时刻，也就是本地时间的下一个 0 点。 */
function endOfToday(now = Date.now()) {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

/** 到点了：这一轮要不要弹。卡片已经在显示、用户正在用 Quadrant、Q1 是空的、还在静音期内，都不弹。 */
function shouldRemind({ now, quietUntil = 0, showing = false, focused = false, count = 0 }) {
  return !showing && !focused && count > 0 && now >= quietUntil;
}

/** 下一次看一眼的时间：固定每 15 分钟一个点，step 可以换成别的间隔（开发时调快用）。
 *  电脑睡醒错过了好几个点的，排到下一个点，不补弹。 */
function nextDue(now, due, step = INTERVAL) {
  return due + (Math.floor((now - due) / step) + 1) * step;
}

/** 从 reminder.json 读回上次记下的静音时间；没有或者写坏了就是 0（不静音）。 */
function quietFrom(saved) {
  return Number.isFinite(saved?.quietUntil) ? saved.quietUntil : 0;
}

module.exports = { INTERVAL, SNOOZE, endOfToday, shouldRemind, nextDue, quietFrom };
