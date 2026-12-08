import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import schedule from '../desktop/reminder-schedule.js';
import * as M from '../app/src/model.js';

const MINUTE = 60_000;
const T0 = new Date(2026, 11, 8, 10, 0).getTime(); // 2026-12-08 10:00（本地时间）

test('提醒排期：什么时候弹', () => {
  const ok = { now: T0, count: 2 };
  assert.equal(schedule.shouldRemind(ok), true);
  assert.equal(schedule.shouldRemind({ ...ok, showing: true }), false, '卡片已经在显示');
  assert.equal(schedule.shouldRemind({ ...ok, focused: true }), false, '用户正在用 Quadrant');
  assert.equal(schedule.shouldRemind({ ...ok, count: 0 }), false, 'Q1 是空的');
  assert.equal(schedule.shouldRemind({ ...ok, quietUntil: T0 + MINUTE }), false, '静音期内');
  assert.equal(schedule.shouldRemind({ ...ok, quietUntil: T0 }), true, '静音期一到就可以弹');
});

test('提醒排期：固定每 15 分钟一个点，错过的不补', () => {
  assert.equal(schedule.INTERVAL, 15 * MINUTE);
  assert.equal(schedule.SNOOZE, 60 * MINUTE);
  assert.equal(schedule.nextDue(T0, T0), T0 + 15 * MINUTE);
  assert.equal(schedule.nextDue(T0 + 15 * MINUTE, T0), T0 + 30 * MINUTE);
  assert.equal(schedule.nextDue(T0 + 34 * MINUTE, T0), T0 + 45 * MINUTE); // 晚了 19 分钟才看到
  assert.equal(schedule.nextDue(T0 + 190 * MINUTE, T0), T0 + 195 * MINUTE); // 电脑睡了三个小时
  // 换成别的间隔（开发时调快）：同样是固定一个点一个点地走，不能写死 15 分钟
  assert.equal(schedule.nextDue(T0 + 3_000, T0, 20_000), T0 + 20_000);
  assert.equal(schedule.nextDue(T0 + 47_000, T0, 20_000), T0 + 60_000);
  assert.equal(schedule.nextDue(T0 + 47_000, T0 + 20_000, 20_000), T0 + 60_000, '已经晚了一个点：排到再下一个点，不补');
});

test('提醒排期：今天不再提醒，到本地时间的下一个 0 点', () => {
  assert.equal(schedule.endOfToday(T0), new Date(2026, 11, 9, 0, 0).getTime());
  assert.equal(schedule.endOfToday(new Date(2026, 11, 8, 0, 0).getTime()), new Date(2026, 11, 9, 0, 0).getTime(), '0 点整点也算今天');
  assert.equal(schedule.endOfToday(new Date(2026, 11, 31, 23, 59).getTime()), new Date(2027, 0, 1, 0, 0).getTime(), '跨年');
});

test('提醒排期：读回上次记下的静音时间', () => {
  assert.equal(schedule.quietFrom({ quietUntil: 123 }), 123);
  assert.equal(schedule.quietFrom(null), 0);
  assert.equal(schedule.quietFrom({}), 0);
  assert.equal(schedule.quietFrom({ quietUntil: '明天' }), 0);
});

/* ---------- 升级：v0.1.0 存下的数据要原样读进来 ---------- */
// v0.1.0 的 data.json 原样格式：9 件事，四个象限都有，含已完成、已删除、带截止日期和 Markdown 描述的
const OLD = JSON.parse(readFileSync(new URL('./fixtures/v0.1.0-data.json', import.meta.url), 'utf8'));

test('升级：v0.1.0 的数据一件不少、内容不变', () => {
  const out = M.normalizeState(OLD);
  assert.equal(out.tasks.length, OLD.tasks.length, '事项数量不变');
  assert.deepEqual(out.tasks, OLD.tasks, '每一件的每个字段都和原来一样');
  assert.deepEqual(out.settings, OLD.settings);
});

test('升级：读进来再存下去，文件内容不变', () => {
  const once = M.normalizeState(OLD);
  const onDisk = JSON.parse(JSON.stringify({ tasks: once.tasks, settings: once.settings }, null, 2)); // 主进程写盘的格式
  assert.deepEqual(onDisk, OLD);
  assert.deepEqual(M.normalizeState(onDisk), once, '反复读写结果相同');
});
