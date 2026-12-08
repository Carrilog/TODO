// 用打包后的 Mac 版读一份旧版数据的副本，确认四个象限里的事项一件不少、一字不差。
// 应用隐藏启动，数据放进临时目录，不碰真实数据；只输出数量和结论，不输出事项内容。
// 用法：pnpm run verify:upgrade [data.json 的路径]    不给路径就用 test/fixtures/v0.1.0-data.json
'use strict';
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'dist', 'mac-universal', 'Quadrant.app');
const EXE = path.join(APP, 'Contents', 'MacOS', 'Quadrant');
const SEED = process.argv[2] || path.join(ROOT, 'test', 'fixtures', 'v0.1.0-data.json');
const QUADS = ['q1', 'q2', 'q3', 'q4'];
const failures = [];
const check = (name, ok, extra) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || extra === undefined ? '' : '  →  ' + JSON.stringify(extra)}`);
  if (!ok) failures.push(name);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// 比内容而不是比字节：应用退出时会把读进来的内容原样再写一遍，文件末尾有没有换行之类的差别不算数
const same = (text) => JSON.stringify(JSON.parse(text));
const running = () => spawnSync('pgrep', ['-f', EXE]).stdout.toString().trim().length > 0;

(async () => {
  if (process.platform !== 'darwin') return console.log('INFO 这项检查要启动打包后的 Mac 版，只能在 Mac 上做，已跳过');
  if (typeof WebSocket !== 'function') return console.log('INFO 这项检查需要 Node 22 及以上，已跳过');
  if (!fs.existsSync(SEED)) return console.log(`INFO 找不到数据样本 ${SEED}，已跳过`);
  if (!fs.existsSync(EXE)) {
    console.log(`FAIL 没有打包后的应用 ${APP}，先执行 pnpm run dist:mac`);
    process.exit(1);
  }

  // 从样本里算出应该看到什么：每个象限里进行中事项的标题（按顺序）和数量，以及已完成、回收站的数量
  const file = JSON.parse(fs.readFileSync(SEED, 'utf8'));
  const active = (q) => file.tasks.filter((t) => t.status === 'active' && t.q === q);
  const wantTitles = Object.fromEntries(QUADS.map((q) => [q, active(q).map((t) => t.title.trim())]));
  const wantCounts = Object.fromEntries(QUADS.map((q) => [q, active(q).length]));
  const wantViews = [file.tasks.filter((t) => t.status === 'done').length, file.tasks.filter((t) => t.status === 'trashed').length];

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'quadrant-upgrade-'));
  const copy = path.join(userData, 'data.json');
  fs.copyFileSync(SEED, copy);
  const before = same(fs.readFileSync(copy, 'utf8'));
  const port = await new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
  });
  let ws = null;

  try {
    // 隐藏启动（不在屏幕上出现）：主进程走 Node 调试端口，页面用 webContents.executeJavaScript 读
    execFileSync('open', ['-g', '-j', '-n', APP, '--args', `--inspect=${port}`, `--user-data-dir=${userData}`]);
    let target = null;
    for (let i = 0; i < 150 && !target; i++) {
      await sleep(200);
      target = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).then((list) => list.find((t) => t.webSocketDebuggerUrl)).catch(() => null);
    }
    if (!target) throw new Error('主进程没有打开调试端口');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let seq = 0;
    const waiting = new Map();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      const done = waiting.get(m.id);
      if (!done) return;
      waiting.delete(m.id);
      if (m.error || m.result?.exceptionDetails) done.reject(new Error(JSON.stringify(m.error || m.result.exceptionDetails)));
      else done.resolve(m.result.result.value);
    };
    const evaluate = (expression) => {
      const id = ++seq;
      return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
    };
    const E = `(typeof require === 'function' ? require : process.mainModule.require)('electron')`;
    const main = (expression) => evaluate(`(() => { ${expression} })()`);
    const page = (body) => evaluate(`${E}.BrowserWindow.getAllWindows()[0]?.webContents.executeJavaScript(${JSON.stringify(`(() => { ${body} })()`)}).catch(() => undefined)`);
    const loaded = () => evaluate(`${E}.BrowserWindow.getAllWindows()[0]?.webContents.executeJavaScript("Boolean(window.quad) && document.querySelectorAll('.card:not(.composer)').length > 0").catch(() => false)`);
    const waitFor = async (fn) => {
      for (let i = 0; i < 75; i++) {
        if (await fn().catch(() => false)) return true;
        await sleep(200);
      }
      return false;
    };

    check('启动：打包后的应用加载完成', await waitFor(loaded));
    const info = await main(`const { app } = ${E}; return { version: app.getVersion(), packaged: app.isPackaged, userData: app.getPath('userData') };`);
    check('运行的是打包后的正式版，读的是临时目录里的副本', info.packaged === true && fs.realpathSync(info.userData) === fs.realpathSync(userData), { 版本: info.version });

    // 标题在页面里比对，只把“是否一致”和数量传出来
    const got = await page(`const want = ${JSON.stringify(wantTitles)};
      const got = Object.fromEntries(${JSON.stringify(QUADS)}.map((id) => [id, [...document.querySelectorAll('.quad[data-q="' + id + '"] .card:not(.composer) .title')].map((n) => n.textContent)]));
      return { same: JSON.stringify(got) === JSON.stringify(want), counts: Object.fromEntries(Object.entries(got).map(([q, list]) => [q, list.length])) };`);
    check(`四个象限的事项一件不少、顺序不变（共 ${Object.values(wantCounts).reduce((a, b) => a + b, 0)} 件进行中）`, got?.same === true && JSON.stringify(got?.counts) === JSON.stringify(wantCounts), { 读到: got?.counts, 应有: wantCounts });
    const views = await page(`return [Number(document.querySelector('[data-view="done"] .tabcount')?.textContent || 0), Number(document.querySelector('[data-view="trash"] .tabcount')?.textContent || 0)];`);
    check('已完成和回收站里的数量不变', JSON.stringify(views) === JSON.stringify(wantViews), { 读到: views, 应有: wantViews });

    evaluate(`${E}.app.quit()`).catch(() => {}); // 和 Cmd+Q 同一条路；不等回复
    ws.close(); // 连着调试端口时，应用会等调试器断开才真正结束
    let alive = true;
    for (let i = 0; i < 40 && alive; i++) { await sleep(250); alive = running(); }
    check('退出：应用正常退出', !alive);
    check('只是读取，数据文件的内容没有变化', fs.existsSync(copy) && same(fs.readFileSync(copy, 'utf8')) === before);
  } catch (err) {
    check('检查执行中断', false, String(err.message || err).split('\n')[0]);
  } finally {
    try { ws?.close(); } catch { /* ignore */ }
    if (running()) spawnSync('pkill', ['-f', EXE]);
    fs.rmSync(userData, { recursive: true, force: true });
  }

  console.log(failures.length ? `\n${failures.length} 项未通过` : '\n全部通过');
  process.exit(failures.length ? 1 : 0);
})();
