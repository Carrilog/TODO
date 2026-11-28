import * as M from './model.js';
import { svg } from './icons.js';
import { get, restoreTask, trashTask, destroyTask, emptyTrash, select } from './store.js';
import { toast } from './toast.js';

let el = null;
let disarmTimer = null;

const COPY = {
  done: { title: '已完成', hint: '做完的事都在这里，可以随时恢复。', empty: '还没有完成的事项', emptyHint: '点卡片左侧的圆圈，或按 Space，即可完成一件事。', time: '完成于' },
  trash: { title: '回收站', hint: '删除的事项先放在这里，随时可以恢复。', empty: '回收站是空的', emptyHint: '删除的事项会留在这里，直到你彻底删除。', time: '删除于' },
};
const STATUS_OF_VIEW = { done: 'done', trash: 'trashed' };

const restore = (task) => {
  const q = M.quadOf(task.q);
  toast(`已恢复到「Q${q.num} ${q.name}」`, restoreTask(task.id));
};

function itemHtml(t, s, copy) {
  const trashed = t.status === 'trashed';
  return `
    <li class="card row${t.id === s.selectedId ? ' is-selected' : ''}" data-id="${M.escapeHtml(t.id)}" tabindex="0">
      <button class="checkbox" type="button" data-act="restore" aria-label="恢复" title="恢复">${svg('restore')}</button>
      <span class="title">${M.escapeHtml(t.title)}</span>
      <span class="meta"><span class="chip">${svg('calendar')}${copy.time} ${M.formatDateTime(t.completedAt ?? t.updatedAt)}</span><span class="chip">Q${M.quadOf(t.q).num}</span></span>
      <span class="rowacts">
        ${trashed
          ? `<button class="btn ghost danger" type="button" data-act="destroy" data-label="彻底删除" data-armed="false">${svg('trash')}<span>彻底删除</span></button>`
          : `<button class="btn ghost" type="button" data-act="trash">${svg('trash')}<span>移到回收站</span></button>`}
      </span>
    </li>`;
}

export function initList() {
  el = document.getElementById('listview');
  el.addEventListener('click', (e) => {
    const button = e.target.closest('[data-act]');
    const item = e.target.closest('[data-id]');
    const task = item ? get().tasks.find((t) => t.id === item.dataset.id) : null;

    if (button?.dataset.act === 'empty') { // 清空回收站不可恢复：要点两次
      if (button.dataset.armed !== 'true') {
        button.dataset.armed = 'true';
        button.querySelector('span').textContent = '再点一次确认';
        clearTimeout(disarmTimer);
        disarmTimer = setTimeout(() => { if (button.isConnected) button.querySelector('span').textContent = '清空回收站'; }, 3000);
        return;
      }
      toast('已清空回收站', emptyTrash());
      return;
    }
    if (!task) return;
    if (button?.dataset.act === 'restore' || e.target.closest('.checkbox')) { restore(task); return; }
    if (button?.dataset.act === 'trash') { toast(`已移到回收站「${task.title}」`, trashTask(task.id)); return; }
    if (button?.dataset.act === 'destroy') {
      if (button.dataset.armed !== 'true') {
        button.dataset.armed = 'true';
        button.querySelector('span').textContent = '再点一次确认';
        clearTimeout(disarmTimer);
        disarmTimer = setTimeout(() => { if (button.isConnected) button.querySelector('span').textContent = '彻底删除'; }, 3000);
        return;
      }
      destroyTask(task.id);
      toast(`已彻底删除「${task.title}」`);
      return;
    }
    select(task.id);
  });
}

export function renderList() {
  const s = get();
  if (s.view === 'matrix') { el.hidden = true; return; }
  el.hidden = false;
  const copy = COPY[s.view];
  const items = M.byStatus(s.tasks, STATUS_OF_VIEW[s.view]); // 视图名和状态名不完全一样：trash ↔ trashed
  el.innerHTML = `
    <div class="listpage">
      <header class="listhead">
        <h1>${copy.title}</h1>
        <p>${copy.hint}</p>
        ${s.view === 'trash' && items.length ? '<button class="btn ghost danger" type="button" data-act="empty"><span>清空回收站</span></button>' : ''}
      </header>
      ${items.length
        ? `<ul class="cards">${items.map((t) => itemHtml(t, s, copy)).join('')}</ul>`
        : `<div class="empty"><strong>${copy.empty}</strong>${copy.emptyHint}</div>`}
    </div>`;
}
