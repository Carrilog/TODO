// 生成应用图标：build/icon.ico（Windows）和 build/icon.png（macOS 等）。
// 用法：electron build/make-icon.js
'use strict';
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const OUT_DIR = __dirname;
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const RENDER_SIZE = 1024;

// 图案：暖纸色圆角方块，里面是 2×2 四格，右上角（第 1 象限）用陶土色
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
  html, body { margin: 0; width: 100%; height: 100%; background: transparent; }
  .tile { position: absolute; inset: 0; border-radius: 22.5%; background: #f4f1ea; }
  .grid { position: absolute; inset: 23.5%; display: grid; grid-template: 1fr 1fr / 1fr 1fr; gap: 8.5%; }
  .grid i { border-radius: 30%; background: #1e1c18; }
  .grid i.q1 { background: #c15f3c; }
</style></head><body><div class="tile"></div><div class="grid"><i></i><i class="q1"></i><i></i><i></i></div></body></html>`;

// ICO 容器：6 字节文件头 + 每个尺寸 16 字节目录项 + 各尺寸的 PNG 数据
function buildIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // 保留
  header.writeUInt16LE(1, 2); // 类型：图标
  header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  const sizes = [];
  let offset = header.length + dir.length;
  pngs.forEach((png, i) => {
    const side = ICO_SIZES[i];
    const at = i * 16;
    dir.writeUInt8(side >= 256 ? 0 : side, at); // 256 用 0 表示
    dir.writeUInt8(side >= 256 ? 0 : side, at + 1);
    dir.writeUInt8(0, at + 2); // 调色板颜色数
    dir.writeUInt8(0, at + 3); // 保留
    dir.writeUInt16LE(1, at + 4); // 颜色平面
    dir.writeUInt16LE(32, at + 6); // 位深
    dir.writeUInt32LE(png.length, at + 8);
    dir.writeUInt32LE(offset, at + 12);
    offset += png.length;
    sizes.push(`${side}px:${png.length}B`);
  });
  return { ico: Buffer.concat([header, dir, ...pngs]), sizes };
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: RENDER_SIZE,
    height: RENDER_SIZE,
    useContentSize: true,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true },
  });
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`);
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  const image = await win.capturePage();
  const size = image.getSize();
  const pngs = ICO_SIZES.map((side) => image.resize({ width: side, height: side, quality: 'good' }).toPNG());
  const { ico, sizes } = buildIco(pngs);
  fs.writeFileSync(path.join(OUT_DIR, 'icon.ico'), ico);
  fs.writeFileSync(path.join(OUT_DIR, 'icon.png'), image.resize({ width: 512, height: 512, quality: 'good' }).toPNG());

  // 检查：四角应该是透明的，中心的一个格子应该有颜色
  const probe = image.resize({ width: 64, height: 64 }).toBitmap();
  const alphaAt = (x, y) => probe[(y * 64 + x) * 4 + 3];
  console.log(JSON.stringify({
    rendered: size,
    icoBytes: ico.length,
    entries: sizes.join(' '),
    cornerAlpha: alphaAt(1, 1),
    centerAlpha: alphaAt(32, 32),
    tileAlpha: alphaAt(8, 8),
  }));
  app.exit(0);
});
