// 核对构建产物：文件齐全、归档里的代码与源码逐字节一致、图标已打包；
// macOS 另查通用架构与签名，并把打包后的应用真实启动一遍。有哪个平台的产物就核对哪个。
// 用法：pnpm run verify:dist
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const pkg = require('../package.json');
const failures = [];
const check = (name, ok, extra) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || extra === undefined ? '' : '  →  ' + JSON.stringify(extra)}`);
  if (!ok) failures.push(name);
};
const size = (file) => (fs.existsSync(file) ? fs.statSync(file).size : 0);
// 归档与源码不一致通常只是产物打得更早：在核对结果后面补一句重新打包的命令
function checkAsarWithHint(file, script) {
  const before = failures.length;
  checkAsar(file);
  if (failures.length > before) console.log(`     ↑ dist 里的产物早于当前源码，执行 pnpm run ${script} 重新打包`);
}

/* ---------- 归档里的代码就是当前的源码 ---------- */
const SOURCE_FILES = [
  'app/index.html', 'app/src/main.js', 'app/src/board.js', 'app/src/model.js', 'app/src/drag.js', 'desktop/main.js', 'desktop/preload.js', 'app/styles/fonts.css',
  // 提醒卡片：少打包任何一个，正式版弹提醒时就会出错
  'app/reminder.html', 'app/src/reminder.js', 'app/styles/reminder.css', 'desktop/reminder.js', 'desktop/reminder-preload.js', 'desktop/reminder-schedule.js',
];

function checkAsar(file) {
  const asar = fs.readFileSync(file);
  const base = 8 + asar.readUInt32LE(4); // 文件数据从文件头之后开始
  const header = JSON.parse(asar.toString('utf8', 16, 16 + asar.readUInt32LE(12)));
  const nodeOf = (rel) => rel.split('/').reduce((node, part) => node?.files?.[part], header);
  const read = (rel) => {
    const node = nodeOf(rel);
    return node ? asar.subarray(base + Number(node.offset), base + Number(node.offset) + node.size) : null;
  };
  for (const rel of SOURCE_FILES) {
    const packed = read(rel);
    check(`归档内容与源码一致：${rel}`, packed !== null && packed.equals(fs.readFileSync(path.join(ROOT, rel))));
  }

  const names = [];
  (function walk(node, prefix) {
    for (const [name, child] of Object.entries(node.files)) {
      const p = `${prefix}/${name}`;
      if (child.files) walk(child, p); else names.push(p);
    }
  })(header, '');
  const unwanted = names.filter((n) => /smoke|^\/test\/|^\/design\/|node_modules|^\/build\//.test(n));
  check(`归档里只有应用本身（共 ${names.length} 个文件，无测试、调试、依赖）`, unwanted.length === 0, unwanted.slice(0, 5));
  check('标题字体已打包（含许可证）', names.filter((n) => n.startsWith('/app/fonts/')).length === 102 && names.includes('/app/fonts/noto-serif-sc/LICENSE'));

  const packedPkg = JSON.parse(read('package.json').toString('utf8'));
  const picked = (o) => Object.fromEntries(['name', 'productName', 'version', 'main'].map((k) => [k, o[k]]));
  check('归档里的包信息与源码一致（名称、版本、入口）', ['name', 'productName', 'version', 'main'].every((k) => packedPkg[k] === pkg[k]), { packed: picked(packedPkg), source: picked(pkg) });
}

/* ---------- Windows ---------- */
function verifyWindows() {
  const expected = [
    `Quadrant-Setup-${pkg.version}.exe`,
    `Quadrant-${pkg.version}-portable.exe`,
    'win-unpacked/Quadrant.exe',
    'win-unpacked/resources/app.asar',
  ];
  for (const rel of expected) {
    const ok = size(path.join(DIST, rel)) > 1_000_000;
    check(`产物存在：${rel}`, ok, ok ? undefined : '文件不存在或过小');
  }

  const isPE = (file) => {
    const b = fs.readFileSync(file);
    const peOffset = b.length > 0x40 && b.toString('latin1', 0, 2) === 'MZ' ? b.readUInt32LE(0x3c) : -1;
    return peOffset >= 0 && peOffset + 4 <= b.length && b.readUInt32LE(peOffset) === 0x4550;
  };
  check('主程序是 Windows 可执行文件（PE）', isPE(path.join(DIST, 'win-unpacked/Quadrant.exe')));

  checkAsarWithHint(path.join(DIST, 'win-unpacked/resources/app.asar'), 'dist:win');

  // 图标已嵌入主程序
  const ico = fs.readFileSync(path.join(ROOT, 'build/icon.ico'));
  const last = 6 + 16 * (ico.readUInt16LE(4) - 1); // 最后一项是 256px
  const png = ico.subarray(ico.readUInt32LE(last + 12), ico.readUInt32LE(last + 12) + ico.readUInt32LE(last + 8));
  const exe = fs.readFileSync(path.join(DIST, 'win-unpacked/Quadrant.exe'));
  check('图标已嵌入主程序', exe.includes(png.subarray(0, 512)));
  return expected.slice(0, 2);
}

/* ---------- macOS ---------- */
const MAC_APP = path.join(DIST, 'mac-universal', `${pkg.productName}.app`);
const MAC_DMG = `${pkg.productName}-${pkg.version}-mac.dmg`;

// 读出 Mach-O 文件包含哪些架构：胖文件（通用）或单一架构；不是 Mach-O 则返回 null
function archesOf(file) {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(4096);
  fs.readSync(fd, head, 0, 4096, 0);
  fs.closeSync(fd);
  const magic = head.readUInt32BE(0);
  const name = (cputype) => ({ 0x01000007: 'x86_64', 0x0100000c: 'arm64' })[cputype] ?? `0x${cputype.toString(16)}`;
  if (magic === 0xcafebabe || magic === 0xcafebabf) {
    const entry = magic === 0xcafebabe ? 20 : 32; // 胖文件里每个架构一段描述
    return Array.from({ length: head.readUInt32BE(4) }, (_, i) => name(head.readInt32BE(8 + i * entry)));
  }
  if (![0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(magic)) return null;
  return [name(magic === 0xcefaedfe || magic === 0xcffaedfe ? head.readUInt32LE(4) : head.readUInt32BE(4))]; // 瘦文件的 CPU 类型跟魔数同字节序
}

function filesUnder(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) filesUnder(p, out);
    else if (entry.isFile()) out.push(p); // 符号链接不重复算
  }
  return out;
}

function verifyMac() {
  const dmg = path.join(DIST, MAC_DMG);
  const asar = path.join(MAC_APP, 'Contents/Resources/app.asar');
  const exe = path.join(MAC_APP, 'Contents/MacOS', pkg.productName);
  for (const [file, min] of [[dmg, 50_000_000], [asar, 1_000_000], [exe, 100_000]]) {
    const ok = size(file) > min;
    check(`产物存在：${path.relative(DIST, file)}`, ok, ok ? undefined : '文件不存在或过小');
  }
  checkAsarWithHint(asar, 'dist:mac');

  const plist = JSON.parse(spawnSync('plutil', ['-convert', 'json', '-o', '-', path.join(MAC_APP, 'Contents/Info.plist')], { encoding: 'utf8' }).stdout);
  const identity = { CFBundleIdentifier: pkg.build.appId, CFBundleName: pkg.productName, CFBundleExecutable: pkg.productName, LSApplicationCategoryType: pkg.build.mac.category };
  check('应用信息：标识、名称、入口、分类写入 Info.plist，并声明最低系统版本', Object.entries(identity).every(([k, v]) => plist[k] === v) && typeof plist.LSMinimumSystemVersion === 'string', { 最低系统版本: plist.LSMinimumSystemVersion });

  // icns 是一串“类型 + 长度”的记录，每种尺寸一条
  const icns = fs.readFileSync(path.join(MAC_APP, 'Contents/Resources', plist.CFBundleIconFile));
  const types = [];
  for (let at = 8; at + 8 <= icns.length; at += icns.readUInt32BE(at + 4)) types.push(icns.toString('latin1', at, at + 4));
  check('应用图标已打包（icns，16 → 1024px 各尺寸齐全）', icns.toString('latin1', 0, 4) === 'icns' && ['ic04', 'ic05', 'ic07', 'ic08', 'ic09', 'ic11', 'ic12', 'ic13', 'ic14'].every((t) => types.includes(t)), types);

  const binaries = filesUnder(path.join(MAC_APP, 'Contents')).map((file) => ({ file, arches: archesOf(file) })).filter((b) => b.arches);
  const partial = binaries.filter((b) => !(b.arches.includes('x86_64') && b.arches.includes('arm64')));
  check(`可执行文件都是通用架构（x86_64 + arm64，共 ${binaries.length} 个）`, binaries.length > 0 && partial.length === 0, partial.map((b) => `${b.arches.join('+') || '?'} ${path.relative(MAC_APP, b.file)}`));

  // 签名不完整的应用在 Apple Silicon 上会被系统直接拒绝运行
  const verified = spawnSync('codesign', ['--verify', '--deep', '--strict', MAC_APP], { encoding: 'utf8' });
  check('代码签名完整有效', verified.status === 0, verified.stderr.trim() || undefined);
  const detail = spawnSync('codesign', ['-dv', '--verbose=4', MAC_APP], { encoding: 'utf8' }).stderr;
  console.log(`     签名身份：${(/Signature=(.*)/.exec(detail) || [])[1] ?? '未知'}；没有开发者证书时只能是临时签名（adhoc）`);

  check('DMG 校验和正确', spawnSync('hdiutil', ['verify', dmg], { encoding: 'utf8' }).status === 0);

  const mount = fs.mkdtempSync(path.join(os.tmpdir(), 'quadrant-dmg-'));
  try {
    const attached = spawnSync('hdiutil', ['attach', '-nobrowse', '-readonly', '-noverify', '-mountpoint', mount, dmg], { encoding: 'utf8' });
    const items = attached.status === 0 ? fs.readdirSync(mount) : [];
    check('DMG 里是应用和“应用程序”快捷方式', items.includes(`${pkg.productName}.app`) && fs.existsSync(path.join(mount, 'Applications')), items);
    check('DMG 里的应用签名同样完整', attached.status === 0 && spawnSync('codesign', ['--verify', '--deep', '--strict', path.join(mount, `${pkg.productName}.app`)]).status === 0);
  } finally {
    spawnSync('hdiutil', ['detach', mount, '-force']);
    fs.rmSync(mount, { recursive: true, force: true });
  }
}

// 把打包后的应用真实启动一遍（用临时数据目录，不碰用户数据）：
// 主进程走 Node 调试端口，页面用 webContents.executeJavaScript 像用户一样点。
async function verifyMacLaunch() {
  if (typeof WebSocket !== 'function') return console.log('INFO 启动检查需要 Node 22 及以上，已跳过');
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'quadrant-verify-'));
  const port = await new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
  });
  const child = spawn(path.join(MAC_APP, 'Contents/MacOS', pkg.productName), [`--inspect=${port}`, `--user-data-dir=${userData}`], { stdio: 'ignore' });
  const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  const alive = () => child.exitCode === null && child.signalCode === null;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let ws = null;

  try {
    let target = null;
    for (let i = 0; i < 100 && !target; i++) {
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
    const card = '.quad[data-q="q1"] .card:not(.composer)';

    check('启动：打包后的应用能打开并加载完成', await waitFor(loaded));
    const typed = await page(`document.querySelector('[data-add="q1"]').click();
      const i = document.querySelector('.composer input');
      i.value = '打包验证'; i.dispatchEvent(new Event('input', { bubbles: true }));
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      return document.querySelector('${card} .title')?.textContent;`);
    check('使用：在象限里新建一条事项', typed === '打包验证', typed);
    const drawer = await page(`document.querySelector('${card}').click();
      const opened = document.getElementById('drawer').hidden === false;
      document.getElementById('drawer').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return opened && document.body.dataset.open === 'false';`);
    check('使用：点卡片打开详情，Esc 收起', drawer === true);
    await page("document.getElementById('pinBtn').click()");
    await sleep(400);
    check('使用：钉在桌面（窗口置顶）', (await main(`return ${E}.BrowserWindow.getAllWindows()[0].isAlwaysOnTop();`)) === true);
    await page("document.getElementById('pinBtn').click()");

    const info = await main(`const { app, Menu } = ${E};
      const roles = [];
      const walk = (items) => items.forEach((i) => { if (i.role) roles.push(i.role); if (i.submenu) walk(i.submenu.items); });
      walk(Menu.getApplicationMenu().items);
      return { packaged: app.isPackaged, version: app.getVersion(), menu: Menu.getApplicationMenu().items.map((i) => i.label), roles, userData: app.getPath('userData') };`);
    check('正式版：以打包模式运行，版本号正确', info.packaged === true && info.version === pkg.version, { packaged: info.packaged, version: info.version });
    check('菜单栏：应用 / 编辑 / 显示 / 窗口，没有开发者工具，常用操作齐全', JSON.stringify(info.menu) === JSON.stringify([pkg.productName, '编辑', '显示', '窗口']) && !info.roles.includes('toggledevtools') && ['quit', 'copy', 'paste', 'selectall', 'undo', 'close', 'minimize'].every((r) => info.roles.includes(r)), info.menu);
    check('数据：用的是临时测试目录，没有碰真实数据', fs.realpathSync(info.userData) === fs.realpathSync(userData), info.userData);

    await sleep(1000); // 等防抖写盘
    const dataFile = path.join(userData, 'data.json');
    check('数据：事项已写入 data.json', fs.existsSync(dataFile) && JSON.parse(fs.readFileSync(dataFile, 'utf8')).tasks.some((t) => t.title === '打包验证'));

    await main(`return ${E}.BrowserWindow.getAllWindows()[0].close();`); // 等同于点红色按钮或按 Cmd+W
    await sleep(800);
    check('关窗：窗口关掉后应用留在程序坞，不退出', alive() && (await main(`return ${E}.BrowserWindow.getAllWindows().length;`)) === 0);
    await main(`return ${E}.app.emit('activate');`); // 相当于点了一下程序坞图标
    check('程序坞：点图标后窗口重新打开，事项还在', await waitFor(loaded) && (await page(`return document.querySelector('${card} .title')?.textContent;`)) === '打包验证');
    evaluate(`${E}.app.quit()`).catch(() => {}); // 和 Cmd+Q 同一条路；不等回复
    ws.close(); // 连着调试端口时，应用会等调试器断开才真正结束
    check('退出：正常退出，退出码为 0', (await Promise.race([exited, sleep(6000).then(() => '超时')])) === 0);
  } catch (err) {
    check('启动检查执行中断', false, String(err.message || err).split('\n')[0]);
  } finally {
    try { ws?.close(); } catch { /* ignore */ }
    if (alive()) child.kill('SIGKILL');
    fs.rmSync(userData, { recursive: true, force: true });
  }
}

/* ---------- 入口 ---------- */
(async () => {
  const artifacts = [];
  if (fs.existsSync(path.join(DIST, 'win-unpacked/Quadrant.exe'))) artifacts.push(...verifyWindows());
  if (fs.existsSync(MAC_APP)) {
    verifyMac();
    artifacts.push(MAC_DMG);
    if (process.platform === 'darwin') await verifyMacLaunch();
    else console.log('INFO macOS 产物的启动检查只能在 Mac 上做，已跳过');
  }
  check('dist 里有构建产物', artifacts.length > 0);

  for (const rel of artifacts) {
    const file = path.join(DIST, rel);
    if (!fs.existsSync(file)) continue;
    const sum = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    console.log(`SHA256 ${rel}  ${(fs.statSync(file).size / 1048576).toFixed(1)} MB  ${sum}`);
  }

  console.log(failures.length ? `\n${failures.length} 项未通过` : '\n全部通过');
  process.exit(failures.length ? 1 : 0);
})();
