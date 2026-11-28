import { VIEWS, THEMES } from './model.js';
import { svg } from './icons.js';
import { get, setView, setTheme } from './store.js';

const THEME_ICON = { system: 'monitor', light: 'sun', dark: 'moon' };
const THEME_LABEL = { system: '跟随系统', light: '浅色', dark: '深色' };

export function initTopbar() {
  document.getElementById('viewTabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-view]');
    if (tab) setView(tab.dataset.view);
  });
  document.getElementById('themeBtn').addEventListener('click', () => {
    const next = THEMES[(THEMES.indexOf(get().settings.theme) + 1) % THEMES.length];
    setTheme(next);
  });
  // 置顶由主进程执行，结果通过 window:pinned 事件回传
  document.getElementById('pinBtn').addEventListener('click', () => window.quad.setPinned(!get().pinned));
}

export function renderTopbar() {
  const s = get();
  const count = (status) => s.tasks.filter((t) => t.status === status).length;
  const badge = { done: count('done'), trash: count('trashed') };
  const tabs = document.getElementById('viewTabs');
  const html = VIEWS.map((v) => `
    <button type="button" role="tab" data-view="${v.id}" aria-selected="${s.view === v.id}">${v.label}${badge[v.id] ? `<span class="tabcount">${badge[v.id]}</span>` : ''}</button>`).join('');
  if (tabs.innerHTML !== html) tabs.innerHTML = html; // 内容没变就不重建，免得丢焦点

  const pin = document.getElementById('pinBtn');
  pin.innerHTML = svg('pin');
  pin.classList.toggle('is-on', s.pinned);
  pin.setAttribute('aria-pressed', String(s.pinned));

  const theme = document.getElementById('themeBtn');
  theme.innerHTML = svg(THEME_ICON[s.settings.theme]);
  theme.title = `主题：${THEME_LABEL[s.settings.theme]}（点击切换）`;
}
