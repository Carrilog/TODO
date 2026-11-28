import * as M from './model.js';
import { svg } from './icons.js';
import { get, updateTask, moveTask, completeTask, restoreTask, trashTask, destroyTask, select } from './store.js';
import { toast } from './toast.js';

let drawer = null;
let currentId = null; // 抽屉当前显示的事项。没换事项时只同步元信息、不重建，否则会打断输入
let disarmTimer = null;

const current = () => get().tasks.find((t) => t.id === currentId) ?? null;

/* 不可恢复的操作要点两次：第一次只是“上膛”，3 秒后自动复原 */
function armed(button) {
  if (button.dataset.armed === 'true') return true;
  button.dataset.armed = 'true';
  button.querySelector('span').textContent = '再点一次确认';
  clearTimeout(disarmTimer);
  disarmTimer = setTimeout(() => {
    if (button.isConnected) {
      button.dataset.armed = 'false';
      button.querySelector('span').textContent = button.dataset.label;
    }
  }, 3000);
  return false;
}

function run(task, button) {
  const kind = button.dataset.act;
  const label = `「${task.title}」`;
  if (kind === 'complete') toast(`已完成${label}`, completeTask(task.id));
  else if (kind === 'trash') toast(`已移到回收站${label}`, trashTask(task.id));
  else if (kind === 'restore') {
    const q = M.quadOf(task.q);
    toast(`已恢复到「Q${q.num} ${q.name}」`, restoreTask(task.id));
  } else if (kind === 'destroy' && armed(button)) {
    destroyTask(task.id);
    toast(`已彻底删除${label}`);
  }
}

export function initDetail() {
  drawer = document.getElementById('drawer');

  drawer.addEventListener('input', (e) => {
    const t = current();
    if (!t) return;
    if (e.target.dataset.field === 'title') updateTask(t.id, { title: e.target.value });
    else if (e.target.dataset.field === 'note') updateTask(t.id, { note: e.target.value });
  });
  drawer.addEventListener('change', (e) => {
    const t = current();
    if (t && e.target.dataset.field === 'due') updateTask(t.id, { due: e.target.value || null });
  });
  // 标题留空时补一个占位，保证卡片上始终有字
  drawer.addEventListener('focusout', (e) => {
    const t = current();
    if (!t || e.target.dataset.field !== 'title') return;
    e.target.value = e.target.value.trim() || '（无标题）';
    updateTask(t.id, { title: e.target.value });
  });
  drawer.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); select(null); }
  });
  drawer.addEventListener('click', (e) => {
    const t = current();
    if (!t) return;
    if (e.target.closest('[data-close]')) { select(null); return; }
    const link = e.target.closest('a[data-external]');
    if (link) { e.preventDefault(); window.quad.openExternal(link.getAttribute('href')); return; }
    // 注意：抽屉自身的状态用 data-pane，页签按钮用 data-tab，两者不能同名，
    // 否则“closest('[data-tab]')”会一路匹配到抽屉本身，吞掉抽屉里所有按钮的点击。
    const tab = e.target.closest('.d-tabs [data-tab]');
    if (tab) { drawer.dataset.pane = tab.dataset.tab; syncTabs(); return; }
    const quad = e.target.closest('[data-q]');
    if (quad && t.status === 'active' && quad.dataset.q !== t.q) moveTask(t.id, quad.dataset.q);
    const button = e.target.closest('[data-act]');
    if (button) run(t, button);
  });
}

export function focusTitle() {
  drawer.querySelector('[data-field="title"]')?.focus();
}

function syncTabs() {
  for (const b of drawer.querySelectorAll('.d-tabs [data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === drawer.dataset.pane));
  const t = current();
  if (t && drawer.dataset.pane === 'preview') drawer.querySelector('[data-preview]').innerHTML = M.renderMarkdown(t.note);
}

function syncMeta(t) {
  const q = M.quadOf(t.q);
  const pill = drawer.querySelector('[data-pill]');
  pill.textContent = `Q${q.num} ${q.name}`;
  pill.className = `qpill ${q.id}`;
  for (const b of drawer.querySelectorAll('[data-q]')) {
    b.setAttribute('aria-pressed', String(b.dataset.q === t.q));
    b.disabled = t.status !== 'active';
  }
  drawer.querySelector('[data-meta]').textContent = `创建于 ${M.formatDateTime(t.createdAt)}`;
  syncTabs();
}

function build(task) {
  if (!task) { drawer.innerHTML = ''; drawer.hidden = true; return; }
  drawer.hidden = false;
  drawer.dataset.pane = 'edit';
  const active = task.status === 'active';
  const trashed = task.status === 'trashed';
  const action = trashed ? 'destroy' : 'trash';
  const actionLabel = trashed ? '彻底删除' : '删除';
  drawer.innerHTML = `
    <header class="d-head">
      <span class="qpill" data-pill></span>
      <span class="spacer"></span>
      <button class="iconbtn" type="button" data-close aria-label="关闭 (Esc)" title="关闭 (Esc)">${svg('x')}</button>
    </header>
    <input class="d-title" data-field="title" aria-label="标题" maxlength="200" autocomplete="off">
    <div class="d-meta">
      <label class="due">${svg('calendar')}<input type="date" data-field="due" aria-label="截止日期"></label>
      <div class="qswitch" role="group" aria-label="所属象限">
        ${[...M.QUADS].sort((a, b) => a.num - b.num).map((q) => `<button type="button" data-q="${q.id}" title="移到 ${q.name}">Q${q.num}</button>`).join('')}
      </div>
      <span data-meta></span>
    </div>
    <div class="d-tabs" role="tablist" aria-label="描述">
      <button type="button" role="tab" data-tab="edit">编辑</button>
      <button type="button" role="tab" data-tab="preview">预览</button>
    </div>
    <div class="d-body">
      <textarea class="d-note" data-field="note" aria-label="详细描述" spellcheck="false"
        placeholder="写点详细描述…&#10;支持 Markdown：# 标题、- 列表、**粗体**、\`代码\`"></textarea>
      <div class="d-preview markdown" data-preview></div>
    </div>
    <footer class="d-foot">
      ${active
        ? `<button class="btn primary" type="button" data-act="complete">${svg('check')}<span>标记完成</span></button>`
        : `<button class="btn primary" type="button" data-act="restore">${svg('restore')}<span>恢复</span></button>`}
      <span class="spacer"></span>
      <button class="btn ghost danger" type="button" data-act="${action}" data-label="${actionLabel}" data-armed="false">${svg('trash')}<span>${actionLabel}</span></button>
    </footer>`;
  drawer.querySelector('[data-field="title"]').value = task.title;
  drawer.querySelector('[data-field="note"]').value = task.note;
  drawer.querySelector('[data-field="due"]').value = task.due ?? '';
  syncMeta(task);
}

export function renderDetail() {
  const task = get().tasks.find((t) => t.id === get().selectedId) ?? null;
  if ((task?.id ?? null) !== currentId) { currentId = task?.id ?? null; build(task); }
  else if (task) syncMeta(task);
}
