// 入口：装配各个模块，并在状态变化时重绘。
import * as M from './model.js';
import * as store from './store.js';
import { initToasts } from './toast.js';
import { initTopbar, renderTopbar } from './topbar.js';
import { initBoard, renderBoard } from './board.js';
import { initDetail, renderDetail } from './detail.js';
import { initList, renderList } from './listview.js';
import { initDrag } from './drag.js';
import { initShortcuts } from './shortcuts.js';

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
let reported = ''; // 上一次报给主进程的 Q1 内容；没变就不重复发

// 重要且紧急的事项报给主进程，由它每 15 分钟提醒一次（desktop/reminder.js）
function reportUrgent() {
  const s = store.get();
  const payload = { theme: s.settings.theme, items: M.activeIn(s.tasks, 'q1').map((t) => ({ id: t.id, title: t.title, due: t.due })) };
  const json = JSON.stringify(payload);
  if (json === reported) return;
  reported = json;
  window.quad.reportUrgent(payload);
}

export function render() {
  const s = store.get();
  const dark = s.settings.theme === 'dark' || (s.settings.theme === 'system' && systemDark.matches);
  document.body.dataset.theme = dark ? 'dark' : 'light';
  document.body.dataset.view = s.view;
  document.body.dataset.open = String(Boolean(s.selectedId));
  if (dark !== render.dark) { render.dark = dark; window.quad.setChrome(dark); } // 标题栏按钮跟随主题（仅 Windows 生效）

  renderTopbar();
  renderBoard();
  renderList();
  renderDetail();
  reportUrgent();
}

async function boot() {
  const prefs = await window.quad.getWindowPrefs();
  document.body.dataset.platform = prefs.platform;
  store.setPinned(prefs.pinned);

  initToasts();
  initTopbar();
  initBoard();
  initDetail();
  initList();
  initDrag();
  initShortcuts();
  window.quad.onPinned(store.setPinned);
  systemDark.addEventListener('change', () => { if (store.get().settings.theme === 'system') render(); });

  await store.init();
  store.subscribe(render);
  render();
  window.addEventListener('beforeunload', store.flush);

  // 从提醒卡片点过来：回到矩阵，展开那件事
  window.quad.onReveal((id) => {
    if (!store.get().tasks.some((t) => t.id === id)) return;
    store.setView('matrix');
    store.select(id);
  });

  if (prefs.smoke) window.__quad = store; // 冒烟测试通过它读写状态
}

boot();
