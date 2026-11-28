// 领域模型：纯函数，不依赖 DOM，可在 Node 里直接测试。

// 第 1–4 象限沿用艾森豪威尔矩阵的惯用编号；数组顺序即棋盘的阅读顺序
export const QUADS = [
  { id: 'q2', num: 2, name: '重要 · 不紧急', action: '安排计划', hint: '重要的事，留给时间而不是压力。' },
  { id: 'q1', num: 1, name: '重要 · 紧急', action: '立即去做', hint: '只放今天必须完成的事。' },
  { id: 'q4', num: 4, name: '不重要 · 不紧急', action: '少做或不做', hint: '拖到这里的事，可以安心放下。' },
  { id: 'q3', num: 3, name: '不重要 · 紧急', action: '委托他人', hint: '按时完成才重要，不一定非得你来做。' },
];
export const QUAD_IDS = QUADS.map((q) => q.id);
export const quadOf = (id) => QUADS.find((q) => q.id === id) ?? null;

export const VIEWS = [
  { id: 'matrix', label: '矩阵' },
  { id: 'done', label: '已完成' },
  { id: 'trash', label: '回收站' },
];
export const THEMES = ['system', 'light', 'dark'];
export const STATUSES = ['active', 'done', 'trashed'];

/* ---------- 日期 ---------- */
const pad = (n) => String(n).padStart(2, '0');
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function parseISODate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === 'string' ? s : '');
  if (!m) return null;
  const [year, month, day] = [+m[1], +m[2], +m[3]];
  const d = new Date(Date.UTC(year, month - 1, day));
  // 2026-13-40 这类日期会被 Date 自动进位，所以逐项核对
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? d : null;
}

export function formatDateTime(ts) {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 截止日期的显示标签。today 也用 ISO 日期，方便测试。 */
export function dueInfo(due, today = toISODate(new Date())) {
  const target = parseISODate(due);
  const now = parseISODate(today);
  if (!target || !now) return null;
  const diff = Math.round((target - now) / 86400000);
  const day = `${target.getUTCMonth() + 1} 月 ${target.getUTCDate()} 日`;
  const weekday = WEEKDAYS[target.getUTCDay()];
  if (diff < 0) return { label: `逾期 ${-diff} 天`, long: `${day} · ${weekday}`, state: 'overdue' };
  if (diff === 0) return { label: '今天', long: `今天 · ${day}`, state: 'today' };
  if (diff === 1) return { label: '明天', long: `明天 · ${day}`, state: 'later' };
  return { label: day, long: `${day} · ${weekday}`, state: 'later' };
}

/* ---------- 事项 ---------- */
export const isTitleOk = (title) => typeof title === 'string' && title.trim().length > 0;
const nowOr = (ts) => (Number.isFinite(ts) ? ts : null);

export function createTask({ title, q = 'q2', note = '', due = null } = {}, time = Date.now(), id = globalThis.crypto.randomUUID()) {
  return { id, title: String(title).trim(), note: String(note ?? ''), due: parseISODate(due) ? due : null, q, status: 'active', createdAt: time, updatedAt: time, completedAt: null };
}

/** 首次启动时的上手事项：本身就是使用说明，可以随时完成或删掉。 */
export function starterTask(time = Date.now()) {
  const note = [
    '## 这个工具怎么用',
    '',
    '- **新建**：点象限右上角的 `+`，输入标题后回车。连续回车可以一直加。',
    '- **排序**：在同一象限里按住卡片上下拖，插到另一张的前面或后面。',
    '- **归类**：把卡片拖到另一个象限；落在某张卡片上按上下半部决定位置，落在空白处排到末尾。',
    '- **详情**：点卡片在右侧展开，可以写描述、设截止日期、直接改象限。',
    '- **键盘**：`Tab` 选中卡片后，`1`–`4` 移到对应象限，`Space` 完成，`Delete` 删除，`N` 新建。',
    '',
    '```js',
    '四个象限：',
    'Q1 重要 · 紧急     → 立即去做',
    'Q2 重要 · 不紧急   → 安排计划',
    'Q3 不重要 · 紧急   → 委托他人',
    'Q4 不重要 · 不紧急 → 少做或不做',
    '```',
    '',
    '右上角的图钉可以把窗口**钉在其他程序之上**。',
  ].join('\n');
  return createTask({ title: '点开我：半分钟学会四象限', q: 'q2', note }, time, 'starter');
}

export const activeIn = (tasks, q) => tasks.filter((t) => t.status === 'active' && t.q === q);

/** 已完成按完成时间倒序，回收站按删除时间倒序。 */
export function byStatus(tasks, status) {
  return tasks.filter((t) => t.status === status).sort((a, b) => (b.completedAt ?? b.updatedAt ?? 0) - (a.completedAt ?? a.updatedAt ?? 0));
}

export const addTask = (tasks, task) => [...tasks, task];

/**
 * 移动一个进行中的事项：跨象限或象限内排序。
 * index 是它在目标象限里的新下标（省略或越界时排到末尾）。
 * 返回新数组：进行中的事项按象限分组，其余事项排在后面。
 */
export function moveTask(tasks, id, toQuad, index, time = Date.now()) {
  const task = tasks.find((t) => t.id === id);
  if (!task || task.status !== 'active' || !QUAD_IDS.includes(toQuad)) return tasks;
  const lists = Object.fromEntries(QUAD_IDS.map((q) => [q, activeIn(tasks, q).filter((t) => t.id !== id)]));
  const target = lists[toQuad];
  const at = index == null ? target.length : Math.max(0, Math.min(target.length, Math.trunc(index)));
  target.splice(at, 0, { ...task, q: toQuad, updatedAt: time });
  return [...QUAD_IDS.flatMap((q) => lists[q]), ...tasks.filter((t) => t.status !== 'active')];
}

export function updateTask(tasks, id, patch, time = Date.now()) {
  return tasks.map((t) => (t.id === id ? { ...t, ...patch, id: t.id, updatedAt: time } : t));
}

export function setStatus(tasks, id, status, time = Date.now()) {
  if (!STATUSES.includes(status)) return tasks;
  return tasks.map((t) => (t.id === id ? { ...t, status, completedAt: status === 'done' ? time : null, updatedAt: time } : t));
}

export const removeTask = (tasks, id) => tasks.filter((t) => t.id !== id);

/** 校验从磁盘读回的数据：丢弃不合法的条目，补齐缺失的字段。 */
export function normalizeState(raw) {
  const source = raw && typeof raw === 'object' && Array.isArray(raw.tasks) ? raw.tasks : [];
  const seen = new Set();
  const tasks = [];
  for (const t of source) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id || seen.has(t.id) || !isTitleOk(t.title)) continue;
    seen.add(t.id);
    tasks.push({
      id: t.id,
      title: t.title.trim(),
      note: typeof t.note === 'string' ? t.note : '',
      due: parseISODate(t.due) ? t.due : null,
      q: QUAD_IDS.includes(t.q) ? t.q : 'q2',
      status: STATUSES.includes(t.status) ? t.status : 'active',
      createdAt: nowOr(t.createdAt) ?? 0,
      updatedAt: nowOr(t.updatedAt) ?? 0,
      completedAt: nowOr(t.completedAt),
    });
  }
  const theme = raw?.settings?.theme;
  return { tasks, settings: { theme: THEMES.includes(theme) ? theme : 'system' } };
}

/* ---------- Markdown（够用就好：标题、列表、代码、粗斜体、链接） ---------- */
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function inline(text) {
  return String(text).split(/(`[^`]+`)/).map((part, i) => {
    if (i % 2) return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
    let s = escapeHtml(part);
    s = s.replace(/\*\*([^*\s][^*]*?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>');
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" data-external>$1</a>');
    return s;
  }).join('');
}

export function renderMarkdown(text) {
  const out = [];
  let list = null;
  let code = null;
  let para = [];
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const closePara = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
  for (const raw of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    if (code) {
      if (/^\s*```\s*$/.test(raw)) { out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`); code = null; } else code.push(raw);
      continue;
    }
    if (/^\s*```/.test(raw)) { closePara(); closeList(); code = []; continue; }
    const heading = /^(#{1,3})\s+(.*)$/.exec(raw);
    if (heading) { closePara(); closeList(); out.push(`<h${heading[1].length + 1}>${inline(heading[2])}</h${heading[1].length + 1}>`); continue; }
    const item = /^\s*[-*]\s+(.*)$/.exec(raw) ?? /^\s*\d+[.)]\s+(.*)$/.exec(raw);
    if (item) {
      closePara();
      const kind = /^\s*\d/.test(raw) ? 'ol' : 'ul';
      if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline(item[1])}</li>`);
      continue;
    }
    closeList();
    if (raw.trim() === '') closePara(); else para.push(raw);
  }
  if (code) out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
  closePara();
  closeList();
  return out.join('');
}
