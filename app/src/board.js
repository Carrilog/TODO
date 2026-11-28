import * as M from './model.js';
import { svg } from './icons.js';
import { get, addTask, completeTask, select, openComposer, closeComposer } from './store.js';
import { toast } from './toast.js';

let board = null;
let composer = null; // 新建输入框：常驻节点，重绘卡片时不销毁，否则会丢掉正在输入的内容和焦点
let composerInput = null;
let hovered = 'q2'; // 鼠标最后停留的象限：按 N 时在这里新建

export function initBoard() {
  board = document.getElementById('board');
  board.innerHTML = `
    <span class="axis top col-left">不紧急</span>
    <span class="axis top col-right">紧急</span>
    <span class="axis left top-half">重要</span>
    <span class="axis left bottom-half">不重要</span>` + M.QUADS.map((q) => `
    <section class="quad ${q.id}" data-q="${q.id}" aria-labelledby="h-${q.id}">
      <header>
        <span class="qnum" aria-hidden="true">Q${q.num}</span>
        <h2 id="h-${q.id}">${q.name}</h2>
        <span class="action">${q.action}</span>
        <span class="count">0</span>
        <button class="iconbtn add" type="button" data-add="${q.id}" aria-label="在${q.name}中新建" title="新建 (N)">${svg('plus')}</button>
      </header>
      <div class="dropzone">
        <ul class="cards" aria-label="${q.name}"></ul>
        <div class="empty"><strong>还没有事项</strong>${q.hint}</div>
      </div>
    </section>`).join('');

  composer = document.createElement('li');
  composer.className = 'card composer';
  composer.innerHTML = `
    <span class="checkbox" aria-hidden="true"></span>
    <input type="text" maxlength="200" placeholder="输入标题，回车创建" aria-label="新事项标题">
    <kbd>Enter</kbd>`;
  composerInput = composer.querySelector('input');
  composerInput.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return; // 输入法正在选词
    if (e.key === 'Enter') {
      e.preventDefault();
      const title = composerInput.value.trim();
      if (!title) return;
      addTask({ title, q: get().composer });
      composerInput.value = '';
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      closeComposer();
    }
  });
  composerInput.addEventListener('blur', () => {
    if (!composerInput.value.trim()) closeComposer();
  });

  board.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) { openComposer(add.dataset.add); composerInput.focus(); return; }
    if (e.target.closest('.composer')) return;
    const card = e.target.closest('.card:not(.composer)');
    if (card) {
      const task = get().tasks.find((t) => t.id === card.dataset.id);
      if (!task) return;
      if (e.target.closest('.checkbox')) {
        toast(`已完成「${task.title}」`, completeTask(task.id));
      } else {
        select(get().selectedId === task.id ? null : task.id);
      }
      return;
    }
    // 点象限的空白处收起详情
    if (get().selectedId && !e.target.closest('button')) select(null);
  });
  board.addEventListener('pointerover', (e) => {
    const q = e.target.closest('.quad');
    if (q) hovered = q.dataset.q;
  });
}

/** 按 N 新建时用的象限：键盘焦点所在的象限优先，其次是鼠标最后停留的象限。 */
export function composerTarget() {
  const focused = document.activeElement?.closest?.('.quad');
  return focused?.dataset.q ?? hovered;
}

export function focusComposer() {
  composerInput.focus();
}

// 模板里不留空白：否则会生成文本节点，卡片被拖走后列表就不算 :empty，空状态提示出不来
function cardHtml(t, s) {
  const due = M.dueInfo(t.due);
  const parts = [
    `<li class="card${t.id === s.selectedId ? ' is-selected' : ''}" data-id="${M.escapeHtml(t.id)}" tabindex="0">`,
    '<span class="checkbox" aria-hidden="true"></span>',
    `<span class="title">${M.escapeHtml(t.title)}</span>`,
    due ? `<span class="meta"><span class="chip ${due.state}">${svg('calendar')}${due.label}</span></span>` : '',
    '</li>',
  ];
  return parts.join('');
}

export function renderBoard() {
  const s = get();
  const focusedId = document.activeElement?.closest?.('.card:not(.composer)')?.dataset.id ?? null;

  for (const q of M.QUADS) {
    const section = board.querySelector(`.quad[data-q="${q.id}"]`);
    const list = section.querySelector('.cards');
    const items = M.activeIn(s.tasks, q.id);
    // 清掉所有子节点而不只是元素：残留的空白文本节点会让列表不算 :empty，空状态提示就出不来
    for (const node of [...list.childNodes]) if (node !== composer) node.remove();
    list.insertAdjacentHTML('beforeend', items.map((t) => cardHtml(t, s)).join(''));
    if (s.composer === q.id && composer.parentElement !== list) list.prepend(composer);
    section.querySelector('.count').textContent = items.length;
  }
  if (s.composer === null && composer.parentElement) composer.remove();

  // 卡片被重建后把焦点还回去，键盘操作才连得上
  if (focusedId) board.querySelector(`.card[data-id="${CSS.escape(focusedId)}"]`)?.focus({ preventScroll: true });
}
