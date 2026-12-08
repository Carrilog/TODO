// 冒烟测试：真实启动应用，在窗口里执行用例并断言，再把窗口调到几种尺寸截图。
// 用法：pnpm run smoke
'use strict';
const { app, BrowserWindow, Menu, screen } = require('electron');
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
exports.run = async function run(win, reminder) {
  if (started) return;
  started = true;
  // 兜底：卡住不动（比如某个窗口事件一直不来）就别挂着，5 分钟后按失败处理
  const watchdog = setTimeout(() => { console.log('FAIL 超时：冒烟测试 5 分钟内没有跑完'); app.exit(1); }, 5 * 60_000);
  const results = [];
  let quitCleanly = false; // Mac：全部通过后正常退出（等效 Cmd+Q），而不是被 app.exit 直接杀掉
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const check = (name, ok, extra) => results.push({ name, ok: Boolean(ok), extra });
  const shot = async (name) => {
    const image = await win.capturePage();
    fs.writeFileSync(path.join(OUT, name), image.toPNG());
  };
  // 主窗口：提醒卡片也是 BrowserWindow，按页面地址把它排除掉
  const mainWindow = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && !w.webContents.getURL().includes('reminder.html'));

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

    /* ---------- 重要且紧急的提醒（desktop/reminder.js） ---------- */
    const card = () => reminder.card();
    const cardJs = (code) => card()?.webContents.executeJavaScript(code, true);
    // 点卡片上的按钮。点了之后卡片多半会关掉，而「这段脚本跑完了」的回复有时因此送不回来
    // （Render frame was disposed before the request completed）：卡片确实关了就不算错，卡片还在才是脚本本身出错
    const cardClick = async (selector) => {
      const target = card();
      try {
        await cardJs(`document.querySelector(${JSON.stringify(selector)}).click()`);
      } catch (err) {
        if (!(await waitFor(() => card() !== target, 1000, 50))) throw err;
        console.log(`INFO 点 ${selector} 之后卡片关了，脚本的回复没有送达；不计入失败`);
      }
    };
    const cardShown = () => waitFor(async () => Boolean(card() && card().isVisible()));
    const cardGone = () => waitFor(() => card() === null);
    const Q1 = ['冒烟C', '冒烟A2', '冒烟E']; // 冒烟B 在前面已经被彻底删除了
    const dataPath = path.join(userData, 'data.json');
    const quietPath = path.join(userData, 'reminder.json');
    // 给一件事项设上截止日期：卡片上要显示日期标签
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    await js(`window.__quad.updateTask(window.__quad.get().tasks.find((t) => t.title === '冒烟C').id, { due: ${JSON.stringify(iso)} })`);
    const remembered = reminder.state();
    check('提醒：Q1 的事项报到了主进程', JSON.stringify(remembered.items) === JSON.stringify(Q1), remembered);
    await sleep(800); // 等防抖写盘：接下来提醒只该写 reminder.json，不该碰 data.json
    const dataBefore = fs.readFileSync(dataPath, 'utf8');

    // 不强制的真实路径：把“下一次时间”拨到过去，相当于到点了。跳过的那一轮和弹出的那一轮，排期都往前走一个间隔
    const STEP = 15 * 60_000;
    const upcoming = () => reminder.state().due - Date.now();
    reminder.setDue(Date.now() - 1000);
    reminder.check({ focused: true });
    check('提醒：正在使用 Quadrant 时这一轮不弹，排期走到下一个 15 分钟', card() === null && upcoming() > 0 && upcoming() <= STEP, { upcoming: upcoming() });
    reminder.setDue(Date.now() - 1000);
    reminder.check({ focused: false });
    check('提醒：到点了就按排期弹出，排期再走到下一个 15 分钟', (await cardShown()) && upcoming() > 0 && upcoming() <= STEP, { upcoming: upcoming() });
    await cardClick('[data-act="close"]');
    await cardGone();

    reminder.check({ force: true, focused: true });
    check('提醒：正在使用 Quadrant 时不弹', card() === null);

    reminder.check({ force: true, focused: false });
    check('提醒：Q1 有事、没在看 Quadrant 时弹出卡片', await cardShown());
    if (card()) {
      await sleep(300); // 窗口尺寸可能还会微调一次，等它稳定
      const b = card().getBounds();
      const area = screen.getDisplayMatching(win.getBounds()).workArea;
      const gap = [area.x + area.width - (b.x + b.width), area.y + area.height - (b.y + b.height)]; // 离屏幕右边缘、下边缘的距离
      check('提醒：卡片置顶、不抢焦点、贴在屏幕右下角', card().isAlwaysOnTop() === true && card().isFocused() === false && b.x >= area.x && b.y >= area.y && gap.every((g) => g >= 0 && g <= 40), { bounds: b, area, gap });
      const dom = await cardJs(`({
        title: document.querySelector('.reminder-head h1')?.textContent,
        count: document.querySelector('.count')?.textContent,
        items: [...document.querySelectorAll('.item .title')].map((n) => n.textContent),
        acts: [...new Set([...document.querySelectorAll('[data-act]')].map((n) => n.dataset.act))],
        theme: document.body.dataset.theme,
        chip: document.querySelector('.item .chip')?.textContent ?? null,
        clipped: document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('.foot .btn')].some((n) => n.getBoundingClientRect().bottom > innerHeight),
        box: [innerWidth, innerHeight, document.documentElement.scrollWidth, document.documentElement.scrollHeight],
        foot: [...document.querySelectorAll('.foot .btn')].map((n) => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.bottom)]; }),
      })`);
      check('提醒：卡片列出 Q1 的全部事项，带日期标签，主题和主窗口一致', Boolean(dom) && dom.title === '重要 · 紧急' && dom.items.join() === Q1.join() && dom.count === `${Q1.length} 件` && dom.chip?.includes('今天') && dom.theme === (await js('document.body.dataset.theme')), dom);
      check('提醒：卡片上有打开、稍后、今天不再和关闭，内容没有被窗口裁掉', Boolean(dom) && JSON.stringify(dom.acts) === JSON.stringify(['close', 'item', 'open', 'snooze', 'mute']) && !dom.clipped, dom);
      const shotCard = async (name) => { try { fs.writeFileSync(path.join(OUT, name), (await card().capturePage()).toPNG()); } catch { /* 截不到图不影响结论 */ } };

      // 主窗口换主题，卡片要跟着换；看完把设置换回原样
      const theme = await js('window.__quad.get().settings.theme');
      const follows = [];
      for (const next of ['light', 'dark']) {
        await js(`window.__quad.setTheme(${JSON.stringify(next)})`);
        follows.push((await waitFor(async () => (await cardJs('document.body.dataset.theme')) === next)) && card() !== null);
        await sleep(300);
        await shotCard(`reminder-${next}.png`);
      }
      await js(`window.__quad.setTheme(${JSON.stringify(theme)})`);
      check('提醒：卡片跟随主窗口的主题', follows.every(Boolean), follows);

      await cardClick('[data-act="snooze"]');
      const snoozed = await cardGone();
      const left = JSON.parse(fs.readFileSync(quietPath, 'utf8')).quietUntil - Date.now();
      check('提醒：1 小时后再提醒 —— 卡片收起，一小时内的排期都静音', snoozed && left > 55 * 60_000 && left <= 60 * 60_000, { snoozed, left });
    }
    reminder.check({ force: true, focused: false });
    await sleep(300);
    check('提醒：静音期内不弹', card() === null);
    await sleep(800);
    check('提醒：这些操作只写 reminder.json，没有改写 data.json', fs.readFileSync(dataPath, 'utf8') === dataBefore);

    reminder.clearQuiet();
    reminder.check({ force: true, focused: false });
    const shownAgain = await cardShown();
    // 把 Q1 的事全部搬走再搬回来，顺序不变
    const moveTo = (q, index) => `(() => { for (const title of ${JSON.stringify(Q1)}) { const t = window.__quad.get().tasks.find((x) => x.title === title && x.status === 'active'); window.__quad.moveTask(t.id, ${JSON.stringify(q)}${index === undefined ? '' : `, ${index}`}); } return true; })()`;
    await js(moveTo('q2', 0));
    check('提醒：Q1 清空后卡片自己收起', shownAgain && (await cardGone()));
    await js(moveTo('q1'));
    await js('window.__quad.select(null)');
    await sleep(800);
    const dataMid = fs.readFileSync(dataPath, 'utf8');

    reminder.check({ force: true, focused: false });
    await cardShown();
    const picked = await js("window.__quad.get().tasks.find((t) => t.title === '冒烟A2' && t.status === 'active').id");
    await cardClick(`.item[data-id="${picked}"]`);
    check('提醒：点某件事 —— 回到矩阵、展开这件事、卡片收起', (await cardGone()) && (await js('window.__quad.get().view')) === 'matrix' && (await js('window.__quad.get().selectedId')) === picked && (await js('document.body.dataset.open')) === 'true');
    await js('window.__quad.select(null)');

    reminder.check({ force: true, focused: false });
    await cardShown();
    await cardClick('[data-act="close"]');
    check('提醒：直接关掉卡片不改变排期', (await cardGone()) && reminder.state().quietUntil === 0);

    reminder.check({ force: true, focused: false });
    await cardShown();
    await cardClick('[data-act="mute"]');
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    const until = JSON.parse(fs.readFileSync(quietPath, 'utf8')).quietUntil;
    check('提醒：今天不再提醒 —— 记到明天 0 点', (await cardGone()) && until === midnight.getTime(), { until, midnight: midnight.getTime() });
    check('提醒：整个过程没有改写 data.json', fs.readFileSync(dataPath, 'utf8') === dataMid);
    reminder.clearQuiet();

    /* ---------- 升级：旧版本存下的数据要原样读进来 ---------- */
    // SMOKE_SEED=/path/to/data.json 可以换成真实数据的副本；结论里只出现数量，不出现内容
    const oldPath = process.env.SMOKE_SEED || path.join(__dirname, '..', 'test', 'fixtures', 'v0.1.0-data.json');
    const old = JSON.parse(fs.readFileSync(oldPath, 'utf8'));
    await sleep(800); // 等防抖写盘，下面的比较从静止状态开始
    await js('window.__quad.get().loaded = false'); // 让页面在重新加载时放弃写盘，否则内存里的旧状态会盖住放进来的旧版数据
    fs.copyFileSync(oldPath, dataPath);
    win.webContents.reload();
    const reloaded = await waitFor(() => js('Boolean(window.__quad && window.__quad.get().loaded)'));
    const shape = 'JSON.stringify(window.__quad.get().tasks.map((t) => [t.id, t.title.trim(), t.note, t.due, t.q, t.status, t.createdAt, t.updatedAt, t.completedAt]))';
    const expected = JSON.stringify(old.tasks.map((t) => [t.id, t.title.trim(), t.note, t.due, t.q, t.status, t.createdAt, t.updatedAt, t.completedAt]));
    const got = reloaded ? await js(shape) : null;
    check(`升级：v0.1.0 存下的 ${old.tasks.length} 件事原样读入，一件不少`, got === expected, got === expected ? undefined : { expected: old.tasks.length, got: reloaded ? JSON.parse(got).length : 0 });
    await sleep(1000);
    check('升级：只是读，没有改写 data.json', fs.readFileSync(dataPath, 'utf8') === fs.readFileSync(oldPath, 'utf8'));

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
      const page = () => mainWindow()?.webContents;
      const reopens = () => waitFor(() => page()?.executeJavaScript('Boolean(window.__quad && window.__quad.get().loaded)', true).catch(() => false));
      check('程序坞：点图标后窗口重新打开，数据还在', (await reopens()) && (await page().executeJavaScript('window.__quad.get().tasks.length')) === count);

      // 主窗口关着（应用留在程序坞）时照样提醒；点卡片上的「打开」能把窗口找回来
      mainWindow().close();
      await waitFor(() => BrowserWindow.getAllWindows().length === 0);
      reminder.check({ force: true, focused: false });
      check('提醒：主窗口关着时照样提醒', await cardShown());
      await cardClick('[data-act="open"]');
      check('提醒：点「打开」把主窗口找回来，数据还在', (await reopens()) && card() === null && (await page().executeJavaScript('window.__quad.get().tasks.length')) === count);
    }
  } catch (err) {
    check('冒烟测试执行中断', false, String(err.stack || err));
  }

  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : '  →  ' + JSON.stringify(r.extra)}`);
  console.log(`\n${results.length - failed.length}/${results.length} 项通过；截图在 ${OUT}`);
  fs.writeFileSync(path.join(OUT, 'smoke.json'), JSON.stringify(results, null, 2));
  clearTimeout(watchdog);
  if (quitCleanly && !failed.length) {
    // Mac 上全部通过时最后正常退出（和 Cmd+Q 走同一条路，数据目录由 will-quit 清理）；退不掉就算失败
    app.quit();
    setTimeout(() => { console.log('FAIL 退出：app.quit 后应用没有结束'); app.exit(1); }, 5000);
    return;
  }
  // app.exit 不会触发 will-quit，这里自己清理。Windows 上有些文件还被占着：清不掉也只是留一个临时目录，不算测试失败
  const leftover = app.getPath('userData');
  try {
    fs.rmSync(leftover, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    console.log(`INFO 临时数据目录没有清掉，可以手动删除：${leftover}`);
  }
  app.exit(failed.length ? 1 : 0);
};
