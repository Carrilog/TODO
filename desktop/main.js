// 主进程：窗口、置顶、本地数据文件、自定义协议。
'use strict';
const { app, BrowserWindow, ipcMain, screen, protocol, net, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const createReminder = require('./reminder');

const APP_DIR = path.join(__dirname, '..', 'app');
const SCHEME = 'app';
const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
const SMOKE = process.argv.includes('--smoke');
const DEV = !app.isPackaged && !SMOKE; // 开发模式：可以打开开发者工具

// 与 styles/tokens.css 保持一致：窗口标题栏按钮的颜色和高度
const CHROME = {
  light: { color: '#F4F1EA', symbolColor: '#1E1C18' },
  dark: { color: '#171614', symbolColor: '#EDE9E1' },
};
const TITLEBAR_HEIGHT = 44;
const MIN_SIZE = { width: 760, height: 520 };
const DEFAULT_SIZE = { width: 1180, height: 760 };

let win = null;
let pinned = false;
let normalBounds = null; // 最大化之前的窗口位置和大小
let persistTimer = null;
let smokeDataDir = null;
let reminder = null; // 重要且紧急的提醒（reminder.js）

/* 冒烟测试用临时数据目录，不碰用户的真实数据 */
if (SMOKE) {
  smokeDataDir = path.join(app.getPath('temp'), `quadrant-smoke-${process.pid}`);
  fs.rmSync(smokeDataDir, { recursive: true, force: true });
  app.setPath('userData', smokeDataDir);
}

/* ---------- 本地文件 ---------- */
const dataFile = (name) => path.join(app.getPath('userData'), name);

function readJSON(name) {
  try {
    return JSON.parse(fs.readFileSync(dataFile(name), 'utf8'));
  } catch {
    return null;
  }
}

function writeJSON(name, value) {
  const target = dataFile(name);
  const temp = `${target}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(temp, JSON.stringify(value, null, 2)); // 先写临时文件再改名，不会留下写了一半的文件
  fs.renameSync(temp, target);
}

function saveState(state) {
  if (!state || typeof state !== 'object' || !Array.isArray(state.tasks)) return false;
  writeJSON('data.json', { tasks: state.tasks, settings: state.settings && typeof state.settings === 'object' ? state.settings : {} });
  return true;
}

/* ---------- 窗口置顶（“钉在桌面”） ---------- */
function setPinned(want) {
  if (!win) return;
  pinned = Boolean(want);
  win.setAlwaysOnTop(pinned, IS_MAC ? 'floating' : undefined);
  win.webContents.send('window:pinned', win.isAlwaysOnTop());
  persistSoon();
}

/* Windows 的标题栏按钮浮在顶栏右侧，颜色跟着主题走 */
function applyChrome(dark) {
  if (IS_WIN && win && !win.isDestroyed()) {
    try {
      win.setTitleBarOverlay({ ...CHROME[dark ? 'dark' : 'light'], height: TITLEBAR_HEIGHT });
    } catch {
      /* 系统不支持时保持默认外观 */
    }
  }
}

function openExternal(url) {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
}

/* ---------- 窗口位置与大小：记住上次的，并保证窗口不会跑到屏幕外 ---------- */
function visibleBounds(saved) {
  const areas = screen.getAllDisplays().map((d) => d.workArea);
  const nums = saved && [saved.x, saved.y, saved.width, saved.height];
  if (Array.isArray(nums) && nums.every(Number.isFinite)) {
    const width = Math.max(MIN_SIZE.width, Math.min(saved.width, 6000));
    const height = Math.max(MIN_SIZE.height, Math.min(saved.height, 6000));
    const cx = saved.x + width / 2;
    const cy = saved.y + height / 2;
    const onScreen = areas.some((a) => cx >= a.x && cx <= a.x + a.width && cy >= a.y && cy <= a.y + a.height);
    if (onScreen) return { x: saved.x, y: saved.y, width, height };
  }
  const primary = screen.getPrimaryDisplay().workArea;
  const width = Math.min(DEFAULT_SIZE.width, primary.width - 40);
  const height = Math.min(DEFAULT_SIZE.height, primary.height - 40);
  return { x: primary.x + Math.round((primary.width - width) / 2), y: primary.y + Math.round((primary.height - height) / 2), width, height };
}

function persistSoon() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(persistWindow, 400);
}

function persistWindow() {
  if (!win) return;
  writeJSON('window.json', { bounds: normalBounds, maximized: win.isMaximized(), pinned });
}

function trackBounds() {
  if (win && !win.isMaximized() && !win.isFullScreen()) normalBounds = win.getBounds();
  persistSoon();
}

function showWindow() {
  if (!win) { createWindow(); return; }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/* ---------- 菜单栏 ---------- */
// macOS 的复制、粘贴、退出等快捷键都由菜单项触发，菜单栏不能是空的；Windows / Linux 不需要菜单，保持不显示。
// Electron 自带的菜单项是英文的，这里统一写成中文。
function createMenu() {
  if (!IS_MAC) return Menu.setApplicationMenu(null);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about', label: `关于 ${app.name}` },
        { type: 'separator' },
        { role: 'hide', label: `隐藏 ${app.name}` },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '显示全部' },
        { type: 'separator' },
        { role: 'quit', label: `退出 ${app.name}` },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '拷贝' },
        { role: 'paste', label: '粘贴' },
        { type: 'separator' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '显示',
      submenu: [
        { role: 'togglefullscreen', label: '切换全屏幕' },
        ...(DEV ? [{ role: 'toggleDevTools', label: '切换开发者工具' }] : []),
      ],
    },
    {
      label: '窗口',
      role: 'window', // 让系统把已打开的窗口列在这个菜单末尾
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        { type: 'separator' },
        { role: 'close', label: '关闭窗口' },
        { type: 'separator' },
        { role: 'front', label: '前置全部窗口' },
      ],
    },
  ]));
}

function createWindow() {
  const saved = readJSON('window.json') ?? {};
  normalBounds = visibleBounds(saved.bounds);

  win = new BrowserWindow({
    ...normalBounds,
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    show: false,
    title: '四象限',
    backgroundColor: CHROME.light.color,
    titleBarStyle: 'hidden', // 隐藏系统标题栏：顶栏自己画，窗口仍可拖动边缘缩放
    ...(IS_WIN ? { titleBarOverlay: { ...CHROME.light, height: TITLEBAR_HEIGHT } } : {}),
    // 红黄绿按钮各占 14pt，间距 6pt：(44 - 14) / 2 = 15，在顶栏里垂直居中；最右边到 70pt，顶栏再留 14pt 才放文字
    ...(IS_MAC ? { trafficLightPosition: { x: 16, y: 15 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  setPinned(saved.pinned === true);
  if (saved.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());

  win.on('resize', trackBounds);
  win.on('move', trackBounds);
  win.on('maximize', persistSoon);
  win.on('unmaximize', () => { trackBounds(); });
  win.on('close', () => { clearTimeout(persistTimer); persistWindow(); }); // 刚拖完窗口就关掉时，别丢最后这 400ms 的变化
  win.on('closed', () => { win = null; });
  reminder.watch(win);

  // 页面只允许待在应用内；链接一律交给系统浏览器
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  if (DEV && !IS_MAC) { // Mac 上开发者工具入口在菜单里，见 createMenu
    win.webContents.on('before-input-event', (_event, input) => {
      if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) {
        win.webContents.toggleDevTools();
      }
    });
  }

  win.loadURL(`${SCHEME}://app/index.html`).then(() => { if (SMOKE) require('./smoke').run(win, reminder); });
}

/* ---------- 应用自身的页面通过 app:// 协议提供：ES 模块在 file:// 下会被跨域策略拦截 ---------- */
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

function handleAppProtocol(request) {
  let file;
  try {
    file = path.resolve(APP_DIR, `.${decodeURIComponent(new URL(request.url).pathname)}`);
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  if (file !== APP_DIR && !file.startsWith(APP_DIR + path.sep)) return new Response('Not found', { status: 404 });
  return net.fetch(pathToFileURL(file).toString());
}

/* ---------- 进程间通信 ---------- */
ipcMain.handle('state:load', () => readJSON('data.json'));
ipcMain.on('state:save-sync', (event, state) => { event.returnValue = saveState(state); });
ipcMain.handle('window:get', () => ({
  platform: process.platform,
  pinned: Boolean(win && win.isAlwaysOnTop()),
  maximized: Boolean(win && win.isMaximized()),
  smoke: SMOKE,
}));
ipcMain.on('window:pin', (_event, want) => setPinned(want));
ipcMain.on('window:chrome', (_event, dark) => applyChrome(dark));
ipcMain.on('open-external', (_event, url) => openExternal(url));

/* ---------- 生命周期 ---------- */
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);

  app.whenReady().then(() => {
    protocol.handle(SCHEME, handleAppProtocol);
    createMenu();
    // 开发模式下程序坞里显示的是 Electron 的默认图标，换成 Quadrant 自己的，免得认不出来
    if (DEV && IS_MAC) app.dock.setIcon(path.join(__dirname, '..', 'build', 'icon.png'));
    // 开发时可以用环境变量把提醒调快，方便看效果；打包后的版本一律按 15 分钟来：
    // QUADRANT_REMINDER_FIRST_MS=5000 QUADRANT_REMINDER_INTERVAL_MS=30000 pnpm start
    const fast = (name) => { const n = Number(process.env[name]); return DEV && Number.isFinite(n) && n >= 1000 ? n : undefined; };
    reminder = createReminder({
      readJSON,
      writeJSON,
      getWindow: () => win,
      showWindow,
      interval: fast('QUADRANT_REMINDER_INTERVAL_MS'),
      firstDelay: fast('QUADRANT_REMINDER_FIRST_MS'),
    });
    reminder.start();
    createWindow();
    app.on('activate', showWindow); // Mac 上点程序坞图标：窗口关着就重新开一个
  });

  // Mac 上关掉窗口后应用留在程序坞，这是系统惯例；其他系统没有窗口就退出
  app.on('window-all-closed', () => { if (!IS_MAC) app.quit(); });
  app.on('will-quit', () => {
    clearTimeout(persistTimer);
    persistWindow();
    // Windows 上退出时有些文件可能还被占着，删不掉也无妨：只是临时目录
    if (smokeDataDir) { try { fs.rmSync(smokeDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* 留着 */ } }
  });
}
