// 冒烟测试：真实启动应用，在窗口里执行用例并断言，再把窗口调到几种尺寸截图。
// 用法：pnpm run smoke
'use strict';
const { app, BrowserWindow, Menu } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const OUT = path.join(__dirname, '..', 'test-output');
const SIZES = [[1440, 900], [1024, 700], [760, 520]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeout = 15000, step = 100) {
  const end = Date.now() + timeout;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await sleep(step);
  }
}

// 窗口里的布局检查：没有横向溢出，元素都在窗口内
const LAYOUT_CHECK = `(() => {
  const vw = innerWidth, vh = innerHeight;
  const bad = [...document.querySelectorAll('.quad, .card, .topbar, .drawer')]
    .filter((el) => el.getBoundingClientRect().width > 0)
    .filter((el) => { const r = el.getBoundingClientRect(); return r.left < -0.5 || r.right > vw + 0.5 || r.top < -0.5 || r.bottom > vh + 0.5; })
    .map((el) => el.className);
  const de = document.documentElement;
  return { vw, vh, ok: de.scrollWidth <= vw && de.scrollHeight <= vh && bad.length === 0, bad };
})()`;

let started = false; // 关窗后重开的窗口会再次走到这里，整套用例只跑一次
exports.run = async function run(win) {
  if (started) return;
  started = true;
  const results = [];
  let quitCleanly = false; // Mac：全部通过后正常退出（等效 Cmd+Q），而不是被 app.exit 直接杀掉
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const check = (name, ok, extra) => results.push({ name, ok: Boolean(ok), extra });
  const shot = async (name) => {
    const image = await win.capturePage();
    fs.writeFileSync(path.join(OUT, name), image.toPNG());
  };

  try {
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    const ready = await waitFor(() => js('Boolean(window.__quad && window.__quad.get().loaded)'));
    check('应用启动并加载完成', ready);
    if (!ready) throw new Error('页面没有就绪');

    // 调试入口：SMOKE_DEBUG='(async () => {...})()' pnpm run smoke —— 在真实窗口里执行一段代码并打印结果
    if (process.env.SMOKE_DEBUG) {
      console.log(JSON.stringify(await js(process.env.SMOKE_DEBUG), null, 2));
      await sleep(300);
      fs.writeFileSync(path.join(OUT, 'debug.png'), (await win.capturePage()).toPNG());
      app.exit(0);
      return;
    }

    for (const r of await js(`(${require('./smoke-renderer').toString()})()`)) results.push(r);

    check('置顶：窗口确实处于置顶状态', win.isAlwaysOnTop() === true);
    await js("document.getElementById('pinBtn').click()");
    await sleep(250);
    check('置顶：再点一次取消', win.isAlwaysOnTop() === false);
    await js("document.getElementById('pinBtn').click()");
    await sleep(250);

    check('窗口：可自由缩放', win.isResizable() === true);
    for (const [w, h] of SIZES) {
      win.setContentSize(w, h);
      await sleep(350);
      await js("window.__quad.select(window.__smoke.byTitle('冒烟C').dataset.id)");
      await sleep(350);
      const layout = await js(LAYOUT_CHECK);
      const [aw, ah] = win.getContentSize();
      check(`布局 ${aw}×${ah}：无溢出、元素都在窗口内`, layout.ok, layout);
      await shot(`app-${aw}x${ah}.png`);
    }

    // 拖拽进行中的样子
    win.setContentSize(1440, 900);
    await sleep(300);
    await js("(() => { window.__quad.select(null); window.__hold = window.__smoke.drag('冒烟A-改', [window.__smoke.quadPoint('q3', 0.45)], true); return true; })()");
    await sleep(400);
    await shot('app-dragging.png');
    await js('window.__hold()');

    // 深色主题
    await js("document.getElementById('themeBtn').click()");
    await sleep(350);
    await shot('app-dark.png');
    await js("document.getElementById('themeBtn').click()");

    win.maximize();
    await sleep(350);
    check('窗口：可最大化', win.isMaximized() === true);
    win.unmaximize();
    await sleep(350);
    check('窗口：可从最大化还原', win.isMaximized() === false);

    await sleep(800); // 等防抖写盘
    const userData = app.getPath('userData');
    const saved = JSON.parse(fs.readFileSync(path.join(userData, 'data.json'), 'utf8'));
    const inMemory = await js('window.__quad.get().tasks.length');
    check('持久化：数据写入 data.json', Array.isArray(saved.tasks) && saved.tasks.length === inMemory, { saved: saved.tasks?.length, inMemory });
    const winJson = JSON.parse(fs.readFileSync(path.join(userData, 'window.json'), 'utf8'));
    check('持久化：记住窗口位置大小和置顶状态', winJson.pinned === true && Number.isFinite(winJson.bounds?.width), winJson);

    const snapshot = 'JSON.stringify(window.__quad.get().tasks.map((t) => [t.id, t.q, t.status, t.title]))';
    const before = await js(snapshot);
    win.webContents.reload();
    const back = await waitFor(() => js('Boolean(window.__quad && window.__quad.get().loaded)'));
    check('重新打开：数据完整恢复', back && (await js(snapshot)) === before, { before, after: back ? await js(snapshot) : null });
    check('重新打开：置顶状态保留', (await js('window.__quad.get().pinned')) === true);

    /* ---------- macOS：菜单栏、关窗后留在程序坞 ---------- */
    if (process.platform === 'darwin') {
      quitCleanly = true;
      const menu = Menu.getApplicationMenu();
      const item = (role) => {
        const find = (items) => items.find((i) => i.role === role) || items.map((i) => (i.submenu ? find(i.submenu.items) : null)).find(Boolean);
        return menu && find(menu.items);
      };
      check('菜单栏：应用 / 编辑 / 显示 / 窗口', menu !== null && JSON.stringify(menu.items.map((i) => i.label)) === JSON.stringify([app.name, '编辑', '显示', '窗口']), menu && menu.items.map((i) => i.label));
      // macOS 上这些快捷键全靠菜单项触发：菜单里没有，按了就没反应（角色名统一是小写）
      const wanted = { quit: 'CommandOrControl+Q', hide: 'Command+H', undo: 'CommandOrControl+Z', redo: 'Shift+CommandOrControl+Z', cut: 'CommandOrControl+X', copy: 'CommandOrControl+C', paste: 'CommandOrControl+V', selectall: 'CommandOrControl+A', minimize: 'CommandOrControl+M', close: 'CommandOrControl+W', togglefullscreen: 'Control+Command+F' };
      check('菜单栏：常用快捷键都绑在菜单项上', Object.entries(wanted).every(([role, accelerator]) => item(role)?.accelerator === accelerator), Object.fromEntries(Object.entries(wanted).map(([role, a]) => [role, item(role)?.accelerator ?? null])));
      check('菜单栏：正式版没有开发者工具入口', item('toggledevtools') === undefined);
      const tl = win.getWindowButtonPosition();
      const wordmark = await js("document.querySelector('.wordmark').getBoundingClientRect().left");
      const lightsRight = tl.x + 14 * 3 + 6 * 2; // 三个按钮各 14pt、间距 6pt
      check('窗口：顶栏文字不压到红黄绿按钮', wordmark - lightsRight >= 12, { trafficLights: tl, lightsRight, wordmark });

      // 关窗不退出（留在程序坞），点图标再开回来
      const count = await js('window.__quad.get().tasks.length');
      let quitting = false;
      app.once('will-quit', () => { quitting = true; });
      win.close(); // 等同于点红色按钮或按 Cmd+W
      const closed = await waitFor(() => BrowserWindow.getAllWindows().length === 0);
      await sleep(700);
      check('关窗：窗口关掉后应用不退出', closed && !quitting, { closed, quitting });
      app.emit('activate'); // 相当于点了一下程序坞图标
      const page = () => BrowserWindow.getAllWindows()[0]?.webContents;
      const reopened = await waitFor(() => page()?.executeJavaScript('Boolean(window.__quad && window.__quad.get().loaded)', true).catch(() => false));
      check('程序坞：点图标后窗口重新打开，数据还在', reopened && (await page().executeJavaScript('window.__quad.get().tasks.length')) === count);
    }
  } catch (err) {
    check('冒烟测试执行中断', false, String(err.stack || err));
  }

  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : '  →  ' + JSON.stringify(r.extra)}`);
  console.log(`\n${results.length - failed.length}/${results.length} 项通过；截图在 ${OUT}`);
  fs.writeFileSync(path.join(OUT, 'smoke.json'), JSON.stringify(results, null, 2));
  if (quitCleanly && !failed.length) {
    // Mac 上全部通过时最后正常退出（和 Cmd+Q 走同一条路，数据目录由 will-quit 清理）；退不掉就算失败
    app.quit();
    setTimeout(() => { console.log('FAIL 退出：app.quit 后应用没有结束'); app.exit(1); }, 5000);
    return;
  }
  fs.rmSync(app.getPath('userData'), { recursive: true, force: true }); // app.exit 不会触发 will-quit，这里自己清理
  app.exit(failed.length ? 1 : 0);
};
