# 四象限 TODO

艾森豪威尔矩阵风格的桌面 TODO：四个象限、拖拽归类、点开写详情。窗口可以自由缩放，也可以钉在其他程序之上。
提供 Windows 和 macOS 两个版本，产物都在 `dist/`：

| 平台 | 产物 | 说明 |
|---|---|---|
| Windows | `Quadrant-Setup-<版本>.exe`、`Quadrant-<版本>-portable.exe` | 安装版与便携版 |
| macOS | `Quadrant-<版本>-mac.dmg` | Apple 芯片与 Intel 芯片通用，需 macOS 13 及以上 |

## 目录

| 路径 | 内容 |
|---|---|
| `app/` | 界面：纯 HTML / CSS / ES 模块，无框架、无构建步骤 |
| `desktop/` | Electron 主进程与 preload；`smoke*.js` 是冒烟测试 |
| `build/` | 应用图标及生成脚本；`verify-dist.js` 核对打包产物 |
| `test/` | 纯逻辑的单元测试 |
| `design/mockup/` | 早期的设计原型，仅作参考 |

## 开发

```sh
pnpm install         # 依赖装完后会自动执行 install-electron，经国内镜像下载 Electron（约 110MB）
pnpm start           # 启动应用；开发模式下 F12 打开开发者工具（Mac 在菜单栏“显示”里）
pnpm test            # 单元测试
pnpm run smoke       # 冒烟测试：真实启动应用跑一遍操作，截图写入 test-output/
pnpm run dist:win    # 构建 Windows 安装包与便携版 exe，输出到 dist/
pnpm run dist:mac    # 构建 macOS 版 DMG，输出到 dist/
pnpm run verify:dist # 核对 dist 里的产物：代码与源码一致、图标已打包；Mac 版另查通用架构与签名，并真实启动一遍
```

打包时 electron-builder 会另外下载 Electron，`.npmrc` 里的镜像对它不生效，要在命令前指定：

```sh
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ \
ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/ \
pnpm run dist:mac
```

调试某段界面逻辑时，可以把代码交给冒烟工具在真实窗口里执行：

```sh
SMOKE_DEBUG='(() => document.querySelector(".quad h2").textContent)()' pnpm run smoke
```

## macOS 版

打开 DMG，把 Quadrant 拖进“应用程序”即可。

- 菜单栏有四项：应用名（关于、隐藏、退出 ⌘Q）、编辑（撤销、重做、剪切、拷贝、粘贴、全选）、显示（切换全屏幕 ⌃⌘F）、窗口（最小化 ⌘M、缩放、关闭窗口 ⌘W）。Mac 上这些快捷键靠菜单项触发，所以菜单栏不能去掉。
- 关掉窗口后应用留在程序坞，点图标就能重新打开；要彻底退出用 ⌘Q。
- 没有开发者证书，只做了临时签名。自己机器上打的包直接能用；拷到别的 Mac 上，首次打开会被系统拦下，到“系统设置 → 隐私与安全性”里点“仍要打开”（旧系统可以右键图标选“打开”）。也可以在终端里执行 `xattr -dr com.apple.quarantine /Applications/Quadrant.app`。
- 以后拿到 Apple 开发者证书，删掉 `package.json` 里 `mac.identity` 和 `mac.hardenedRuntime` 两项，就会改用正式签名。

## 数据

存在系统的用户数据目录，可直接备份：

- Windows：`%APPDATA%\Quadrant\data.json`
- macOS：`~/Library/Application Support/Quadrant/data.json`

窗口的位置、大小和置顶状态记在同目录的 `window.json`。

## 已知限制

- exe 没有代码签名，Windows 首次运行会提示“已保护你的电脑”，需点“更多信息 → 仍要运行”。
- 列表很长时，拖到边缘不会自动滚动。
- 搜索、标签、子任务、重复事项尚未实现。
- 自动化测试覆盖不到 Mac 上的真实按键（⌘C / ⌘V / ⌘Q 等，只能确认菜单项和快捷键绑定齐全）和全屏幕模式，改动这两块后需要手动试一下。
