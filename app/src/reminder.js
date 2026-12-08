// 提醒卡片：列出重要且紧急的事项。内容和主题由主进程推过来，点了按钮再告诉主进程。
import * as M from './model.js';
import { svg } from './icons.js';

const root = document.getElementById('reminder');
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
let payload = { items: [], theme: 'system' };
let lastSize = ''; // 上一次报给主进程的尺寸；没变就不重复报

const isDark = () => payload.theme === 'dark' || (payload.theme === 'system' && systemDark.matches);

function itemHtml(t) {
  const due = M.dueInfo(t.due);
  return `<li><button class="item" type="button" data-act="item" data-id="${M.escapeHtml(t.id)}" title="在 Quadrant 中打开">
    <span class="checkbox" aria-hidden="true"></span>
    <span class="title">${M.escapeHtml(t.title)}</span>
    ${due ? `<span class="chip ${due.state}">${svg('calendar')}${due.label}</span>` : ''}
  </button></li>`;
}

function render() {
  const items = payload.items;
  document.body.dataset.theme = isDark() ? 'dark' : 'light';
  root.innerHTML = `
    <header class="reminder-head">
      <h1>${M.quadOf('q1').name}</h1>
      <span class="count">${items.length} 件</span>
      <button class="iconbtn" type="button" data-act="close" aria-label="关闭提醒" title="关闭">${svg('x')}</button>
    </header>
    <ul class="items">${items.map(itemHtml).join('')}</ul>
    <footer class="foot">
      <button class="btn primary" type="button" data-act="open">打开 Quadrant</button>
      <span class="spacer"></span>
      <button class="btn ghost" type="button" data-act="snooze" title="这一个小时里不再提醒">1 小时后再提醒</button>
      <button class="btn ghost" type="button" data-act="mute" title="到明天为止不再提醒">今天不再提醒</button>
    </footer>`;
  reportSize();
  document.fonts.ready.then(reportSize); // 标题字体加载完可能换行，到时再量一次
}

// 高度随事项多少变化：量好了告诉主进程去调整窗口大小。连同窗口的可视高度一起报，
// 主进程按两者的差来调，不用假设窗口拿到的尺寸和请求的一模一样。窗口大小变了就再量一次。
function reportSize() {
  if (!root.childElementCount) return; // 还没有内容时不量，否则会把一张空卡片显示出来
  const size = { height: Math.ceil(document.body.getBoundingClientRect().height), viewport: innerHeight };
  const key = JSON.stringify(size);
  if (key === lastSize) return;
  lastSize = key;
  window.reminder.sized(size);
}

root.addEventListener('click', (e) => {
  const button = e.target.closest('[data-act]');
  if (!button) return;
  const act = button.dataset.act;
  if (act === 'item') window.reminder.open(button.dataset.id);
  else if (act === 'open') window.reminder.open(null);
  else if (act === 'snooze') window.reminder.snooze();
  else if (act === 'mute') window.reminder.muteToday();
  else if (act === 'close') window.reminder.close();
});

// 主进程等页面加载完（样式表都生效了）才把内容推过来：太早画的话，量出来的高度是样式生效前的
window.reminder.onShow((next) => { payload = next; render(); });
systemDark.addEventListener('change', () => { if (payload.items.length) render(); });
