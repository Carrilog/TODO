// 入口：装配各个模块，并在状态变化时重绘。
import * as store from './store.js';
import { initToasts } from './toast.js';
import { initTopbar, renderTopbar } from './topbar.js';
import { initBoard, renderBoard } from './board.js';
import { initDetail, renderDetail } from './detail.js';
import { initList, renderList } from './listview.js';
import { initDrag } from './drag.js';
import { initShortcuts } from './shortcuts.js';

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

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

  if (prefs.smoke) window.__quad = store; // 冒烟测试通过它读写状态
}

boot();
