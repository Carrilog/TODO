import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../app/src/model.js';

const T0 = 1_700_000_000_000;
const mk = (id, q, status = 'active') => M.createTask({ title: `任务${id}`, q }, T0, id);

test('moveTask：象限内排序', () => {
  let tasks = [mk('a', 'q2'), mk('b', 'q2'), mk('c', 'q2')];
  const ids = (list, q) => M.activeIn(list, q).map((t) => t.id).join('');
  assert.equal(ids(M.moveTask(tasks, 'a', 'q2', 2), 'q2'), 'bca');
  assert.equal(ids(M.moveTask(tasks, 'c', 'q2', 0), 'q2'), 'cab');
  assert.equal(ids(M.moveTask(tasks, 'c', 'q2', 1), 'q2'), 'acb');
  assert.equal(ids(M.moveTask(tasks, 'b', 'q2', 1), 'q2'), 'abc'); // 原地不动
  assert.equal(ids(M.moveTask(tasks, 'a', 'q2', 99), 'q2'), 'bca'); // 越界即末尾
  assert.equal(ids(M.moveTask(tasks, 'a', 'q2', -5), 'q2'), 'abc'); // 负数即最前
});

test('moveTask：跨象限移动', () => {
  const tasks = [mk('a', 'q2'), mk('b', 'q2'), mk('c', 'q1')];
  let out = M.moveTask(tasks, 'a', 'q1'); // 省略下标：排到末尾
  assert.deepEqual(M.activeIn(out, 'q1').map((t) => t.id), ['c', 'a']);
  assert.deepEqual(M.activeIn(out, 'q2').map((t) => t.id), ['b']);
  out = M.moveTask(out, 'a', 'q3', 0);
  assert.equal(M.activeIn(out, 'q1').length, 1);
  assert.deepEqual(M.activeIn(out, 'q3').map((t) => t.id), ['a']);
  assert.equal(out.find((t) => t.id === 'a').q, 'q3');
});

test('moveTask：不合法的移动不改变数据，也不改原数组', () => {
  const tasks = [mk('a', 'q2'), M.setStatus([mk('d', 'q1')], 'd', 'done')[0]];
  assert.equal(M.moveTask(tasks, 'a', 'q9', 0), tasks); // 没有这个象限
  assert.equal(M.moveTask(tasks, 'nope', 'q1', 0), tasks); // 没有这个事项
  assert.equal(M.moveTask(tasks, 'd', 'q1', 0), tasks); // 已完成的事项不在棋盘上
  const moved = M.moveTask(tasks, 'a', 'q1', 0);
  assert.equal(moved.length, 2, '非进行中的事项保留');
  assert.deepEqual(tasks.map((t) => t.id), ['a', 'd'], '原数组未被修改');
});

test('完成、删除、恢复与彻底删除', () => {
  let tasks = [mk('a', 'q2'), mk('b', 'q2')];
  tasks = M.setStatus(tasks, 'a', 'done', T0 + 5);
  assert.equal(M.activeIn(tasks, 'q2').length, 1);
  assert.equal(tasks[0].completedAt, T0 + 5);
  assert.deepEqual(M.byStatus(tasks, 'done').map((t) => t.id), ['a']);
  tasks = M.setStatus(tasks, 'a', 'active', T0 + 10);
  assert.equal(tasks[0].completedAt, null, '恢复后清掉完成时间');
  assert.deepEqual(M.activeIn(tasks, 'q2').map((t) => t.id), ['a', 'b'], '期间没有拖动过：恢复到原来的位置');
  tasks = M.setStatus(tasks, 'a', 'trashed', T0 + 20);
  tasks = M.moveTask(tasks, 'b', 'q2', 0); // 拖动会把不在棋盘上的事项排到数组末尾
  tasks = M.setStatus(tasks, 'a', 'active', T0 + 30);
  assert.deepEqual(M.activeIn(tasks, 'q2').map((t) => t.id), ['b', 'a'], '期间拖动过：恢复到象限末尾');
  assert.equal(M.setStatus(tasks, 'a', 'bogus'), tasks);
  tasks = M.removeTask(tasks, 'a');
  assert.deepEqual(tasks.map((t) => t.id), ['b']);
});

test('updateTask：可以改字段，但不能改 id', () => {
  const [task] = [mk('a', 'q2')];
  const [out] = M.updateTask([task], 'a', { title: '新标题', id: 'hack', q: 'q1' }, T0 + 1);
  assert.equal(out.id, 'a');
  assert.equal(out.title, '新标题');
  assert.equal(out.q, 'q1');
  assert.equal(out.updatedAt, T0 + 1);
});

test('dueInfo：今天、明天、逾期与更远的日期', () => {
  assert.deepEqual(M.dueInfo('2026-11-28', '2026-11-28'), { label: '今天', long: '今天 · 11 月 28 日', state: 'today' });
  assert.equal(M.dueInfo('2026-11-29', '2026-11-28').state, 'later');
  assert.equal(M.dueInfo('2026-11-29', '2026-11-28').label, '明天');
  assert.equal(M.dueInfo('2026-11-25', '2026-11-28').label, '逾期 3 天');
  assert.equal(M.dueInfo('2026-11-25', '2026-11-28').state, 'overdue');
  assert.equal(M.dueInfo('2027-01-05', '2026-11-28').label, '1 月 5 日');
  assert.equal(M.dueInfo('2026-11-25', '2026-11-28').long, '11 月 25 日 · 周三');
  for (const bad of [null, '', 'abc', '2026-13-40', undefined]) assert.equal(M.dueInfo(bad, '2026-11-28'), null);
});

test('normalizeState：丢弃坏数据、补齐字段', () => {
  const out = M.normalizeState({
    tasks: [
      { id: 'a', title: '  保留  ', q: 'q3' },
      { id: 'a', title: '重复 id' },
      null,
      { id: 'b', title: '   ' },
      { id: 'c', title: '坏象限', q: 'zz', status: 'nope', due: '2026-99-99', note: 42 },
      'junk',
    ],
    settings: { theme: 'neon' },
  });
  assert.deepEqual(out.tasks, [
    { id: 'a', title: '保留', note: '', due: null, q: 'q3', status: 'active', createdAt: 0, updatedAt: 0, completedAt: null },
    { id: 'c', title: '坏象限', note: '', due: null, q: 'q2', status: 'active', createdAt: 0, updatedAt: 0, completedAt: null },
  ]);
  assert.deepEqual(out.settings, { theme: 'system' });
  assert.deepEqual(M.normalizeState(null), { tasks: [], settings: { theme: 'system' } });
  assert.deepEqual(M.normalizeState('garbage').tasks, []);
  assert.equal(M.normalizeState({ tasks: [], settings: { theme: 'dark' } }).settings.theme, 'dark');
});

test('createTask：裁掉首尾空格，拒绝坏的截止日期', () => {
  const t = M.createTask({ title: '  买牛奶 ', due: 'not-a-date', q: 'q4' }, T0, 'x');
  assert.equal(t.title, '买牛奶');
  assert.equal(t.due, null);
  assert.equal(t.status, 'active');
  assert.match(String(M.createTask({ title: 'a' }).id), /^[\da-f-]{36}$/);
});

test('上手事项：内容完整，可以渲染', () => {
  const t = M.starterTask(T0);
  assert.equal(t.id, 'starter');
  assert.equal(t.q, 'q2');
  assert.ok(M.renderMarkdown(t.note).includes('<pre><code>'));
});

test('renderMarkdown：标题、列表、代码块', () => {
  const html = M.renderMarkdown('# 一\n## 二\n\n- 甲\n- 乙\n\n1. 一\n2) 二\n\n```\n<b>不是标签</b>\n```');
  assert.equal(html, '<h2>一</h2><h3>二</h3><ul><li>甲</li><li>乙</li></ul><ol><li>一</li><li>二</li></ol><pre><code>&lt;b&gt;不是标签&lt;/b&gt;</code></pre>');
});

test('renderMarkdown：行内语法与段落', () => {
  assert.equal(M.renderMarkdown('**粗** *斜* `a<b` [链](https://a.b/c)'), '<p><strong>粗</strong> <em>斜</em> <code>a&lt;b</code> <a href="https://a.b/c" data-external>链</a></p>');
  assert.equal(M.renderMarkdown('第一行\n第二行\r\n\r\n新段落'), '<p>第一行<br>第二行</p><p>新段落</p>');
  assert.equal(M.renderMarkdown('2*3*4  a_b_  snake_case'), '<p>2*3*4  a_b_  snake_case</p>', '普通的星号和下划线不当成强调');
  assert.equal(M.renderMarkdown('[坏链](javascript:alert(1))'), '<p>[坏链](javascript:alert(1))</p>', '只放行 http(s) 链接');
});

test('renderMarkdown：一律转义 HTML', () => {
  for (const evil of ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '"><svg onload=alert(1)>', '<a href="javascript:alert(1)">x</a>']) {
    const html = M.renderMarkdown(evil);
    assert.ok(!/<(img|script|svg|a|iframe)\b/.test(html), html); // 没有生成任何真正的标签
    assert.ok(!/href="javascript:/i.test(html), html); // 也没有生成危险的链接
  }
  assert.equal(M.renderMarkdown('```js\n未闭合的代码块'), '<pre><code>未闭合的代码块</code></pre>');
  assert.equal(M.renderMarkdown(''), '');
  assert.equal(M.renderMarkdown(null), '');
});
