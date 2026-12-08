// 重要且紧急的提醒。程序运行期间每 15 分钟看一眼 Q1：有事项、而且用户没在看 Quadrant 时，
// 在屏幕右下角弹一张置顶的提醒卡片。什么时候弹由 reminder-schedule.js 决定，卡片页面是 app/reminder.html。
'use strict';
const { BrowserWindow, ipcMain, nativeTheme, screen } = require('electron');
const path = require('node:path');
const S = require('./reminder-schedule');

const PAGE = 'app://app/reminder.html';
const WIDTH = 380; // 卡片宽度；高度跟着内容走
const MARGIN = 16; // 离屏幕右边缘、下边缘的距离
const THEMES = ['system', 'light', 'dark'];
const IS_MAC = process.platform === 'darwin';
// 与 styles/tokens.css 的 --surface-2 保持一致：窗口底色，圆角处不会露出别的颜色
const SURFACE = { light: '#ffffff', dark: '#262420' };

module.exports = function createReminder({ readJSON, writeJSON, getWindow, showWindow, interval = S.INTERVAL, firstDelay = interval }) {
  let items = []; // Q1 里进行中的事项，页面报过来的
  let theme = 'system';
  let card = null; // 提醒卡片窗口；为 null 表示没在显示
  let shown = false;
  let due = 0; // 下一次看一眼的时间
  let quietUntil = 0; // 这个时间之前不提醒
  let timer = null;

  const live = () => {
    const w = getWindow();
    return w && !w.isDestroyed() ? w : null;
  };
  const view = () => ({ items, theme });
  const dark = () => theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors);
  const fromCard = (event) => Boolean(card) && event.sender === card.webContents;

  /* ---------- 卡片 ---------- */
  function showCard() {
    if (card) {
      card.webContents.send('reminder:show', view());
      return;
    }
    card = new BrowserWindow({
      width: WIDTH,
      height: 200,
      show: false,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true, // 不占任务栏
      focusable: false, // 不抢键盘焦点：弹出来、点按钮都不会打断正在打的字
      // Mac 上普通窗口就算不能获得焦点，点一下也会把 Quadrant 激活到最前；面板（panel）不会，
      // 而且窗口不在最前时，第一下点击就能点到按钮
      ...(IS_MAC ? { type: 'panel', acceptFirstMouse: true } : {}),
      backgroundColor: SURFACE[dark() ? 'dark' : 'light'],
      title: '重要 · 紧急',
      webPreferences: { preload: path.join(__dirname, 'reminder-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    });
    card.setAlwaysOnTop(true, 'floating');
    card.on('closed', () => { card = null; shown = false; });
    const created = card;
    card.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    card.webContents.on('will-navigate', (event) => event.preventDefault());
    // 等页面加载完（样式表都生效了）再推内容。推早了，页面量出来的高度是样式生效前的，窗口会装不下
    created.webContents.on('did-finish-load', () => { if (card === created) created.webContents.send('reminder:show', view()); });
    card.loadURL(PAGE);
  }

  function closeCard() {
    if (card) card.close();
  }

  // 窗口高度调到刚好装下内容，贴在主窗口所在那块屏幕（没有主窗口就是主屏）可用区域的右下角。
  // 页面报来的是内容高度和当前的可视高度：按两者的差来调，窗口拿到的尺寸和请求的不一致（Windows 上会差几像素）也能对上。
  function fit({ height, viewport }) {
    if (!card) return;
    const main = live();
    const { workArea: area } = screen.getDisplayMatching(main ? main.getBounds() : screen.getPrimaryDisplay().workArea);
    const [, current] = card.getContentSize();
    const h = Math.max(120, Math.min(current + height - viewport, Math.round(area.height * 0.7)));
    card.setContentSize(WIDTH, h);
    card.setPosition(area.x + area.width - WIDTH - MARGIN, area.y + area.height - h - MARGIN);
    if (!shown) {
      shown = true;
      card.showInactive(); // 只显示，不聚焦
    }
  }

  /* ---------- 看一眼 ---------- */
  function check({ force = false, focused } = {}) {
    const now = Date.now();
    if (!force && now < due) return;
    if (!force) due = S.nextDue(now, due, interval);
    const main = live();
    const fire = S.shouldRemind({
      now,
      quietUntil,
      showing: Boolean(card),
      focused: focused ?? Boolean(main && main.isFocused()),
      count: items.length,
    });
    if (fire) showCard();
  }

  function setItems(payload) {
    const list = Array.isArray(payload?.items) ? payload.items : [];
    items = list.flatMap((t) => (t && typeof t.id === 'string' && typeof t.title === 'string' ? [{ id: t.id, title: t.title, due: typeof t.due === 'string' ? t.due : null }] : []));
    theme = THEMES.includes(payload?.theme) ? payload.theme : 'system';
    if (!items.length) closeCard(); // Q1 空了，卡片没有存在的理由
    else if (card) card.webContents.send('reminder:show', view());
  }

  /* ---------- 卡片上的按钮 ---------- */
  function persist() {
    writeJSON('reminder.json', { quietUntil });
  }

  function snooze() {
    quietUntil = Date.now() + S.SNOOZE;
    due = quietUntil; // 一小时后准时再看一眼，不用等下一个 15 分钟的点
    persist();
    closeCard();
  }

  function muteToday() {
    quietUntil = S.endOfToday();
    persist();
    closeCard();
  }

  function open(taskId) {
    closeCard();
    showWindow();
    // 页面可能还没加载完：预加载脚本会先把这条消息存着，等页面来取
    live()?.webContents.send('window:reveal', taskId);
  }

  function start() {
    quietUntil = S.quietFrom(readJSON('reminder.json')); // “今天不再提醒”重启之后还算数
    due = Date.now() + firstDelay;
    timer = setInterval(check, Math.min(30_000, interval));
    ipcMain.on('reminder:items', (_event, payload) => setItems(payload));
    ipcMain.on('reminder:sized', (event, size) => { if (fromCard(event) && Number.isFinite(size?.height) && Number.isFinite(size?.viewport)) fit(size); });
    ipcMain.on('reminder:open', (_event, taskId) => open(typeof taskId === 'string' ? taskId : null));
    ipcMain.on('reminder:snooze', snooze);
    ipcMain.on('reminder:mute', muteToday);
    ipcMain.on('reminder:close', closeCard);
  }

  return {
    start,
    stop: () => clearInterval(timer),
    // 用户回到 Quadrant 了，提醒就多余了。其他系统上关掉主窗口应用就该退出，别让卡片把它留住
    watch(window) {
      window.on('focus', closeCard);
      if (!IS_MAC) window.on('closed', closeCard);
    },
    // 下面几个给冒烟测试用：立刻看一眼（force），并可以指定“用户是不是正在用 Quadrant”
    check,
    setDue: (time) => { due = time; }, // 把“下一次时间”拨到任意时刻，用来走一遍不强制的真实路径
    state: () => ({ items: items.map((t) => t.title), quietUntil, due, showing: Boolean(card) }),
    clearQuiet: () => { quietUntil = 0; persist(); },
    card: () => card,
  };
};
