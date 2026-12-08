# 四象限 TODO

艾森豪威尔矩阵风格的桌面 TODO：四个象限、拖拽归类、点开写详情。放在「重要 · 紧急」里的事项，程序运行期间每 15 分钟会在屏幕右下角提醒一次。
窗口可以自由缩放，也可以钉在其他程序之上。应用基于 Electron 构建，Windows 和 macOS 用的是同一份代码。提供两个平台的版本，产物都在 `dist/`：

| 平台 | 产物 | 说明 |
|---|---|---|
| Windows | `Quadrant-Setup-<版本>.exe`、`Quadrant-<版本>-portable.exe` | 安装版与便携版 |
| macOS | `Quadrant-<版本>-mac.dmg` | Apple 芯片与 Intel 芯片通用，需 macOS 13 及以上 |

## 目录

| 路径 | 内容 |
|---|---|
| `app/` | 界面：纯 HTML / CSS / ES 模块，无框架、无构建步骤；`reminder.html` 是提醒卡片 |
| `desktop/` | Electron 主进程与 preload；`smoke*.js` 是冒烟测试，`reminder*.js` 是提醒的排期与卡片窗口 |
| `build/` | 应用图标及生成脚本；`verify-dist.js` 核对打包产物 |
| `test/` | 纯逻辑的单元测试；`fixtures/` 存着旧版本留下的数据样本，用来验证升级不丢数据 |
| `design/mockup/` | 早期的设计原型，仅作参考 |

## 开发

```sh
pnpm install         # 依赖装完后会自动执行 install-electron，经国内镜像下载 Electron（约 110MB）
pnpm start           # 启动应用；开发模式下 F12 打开开发者工具（Mac 在菜单栏“显示”里）
pnpm test            # 单元测试
pnpm run smoke       # 冒烟测试：真实启动应用跑一遍操作，截图写入 test-output/。用的是临时数据目录，不碰真实数据
pnpm run dist:win    # 构建 Windows 安装包与便携版 exe，输出到 dist/
pnpm run dist:mac    # 构建 macOS 版 DMG，输出到 dist/
pnpm run verify:dist # 核对 dist 里的产物：代码与源码一致、图标已打包；Mac 版另查通用架构与签名，并真实启动一遍
pnpm run verify:upgrade # 用打包后的 Mac 版读一份数据样本，确认旧数据一件不少。默认用 test/fixtures 里的 v0.1.0 样本，也可以指定自己的 data.json（只输出数量，不输出内容）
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

开发时可以把提醒调快，免得每次都等 15 分钟：

```sh
QUADRANT_REMINDER_FIRST_MS=5000 QUADRANT_REMINDER_INTERVAL_MS=30000 pnpm start
```

启动 5 秒后第一次看，之后每 30 秒看一次。只在开发模式下生效，打包后的版本一律按 15 分钟来。

## 提醒

放在「重要 · 紧急」里的事项，程序运行期间每 15 分钟提醒一次：屏幕右下角弹出一张置顶的卡片，列出这些事项，点某一件事可以回到应用里展开它。

- Q1 是空的、或者你正在看 Quadrant（窗口在最前面）时不提醒。窗口在后台、被最小化，或在 Mac 上关掉但留在程序坞时照常提醒。
- 卡片不抢键盘焦点。点「1 小时后再提醒」或「今天不再提醒」只是把卡片收起，不会把 Quadrant 切到最前面。
- 直接点 × 关掉的话，下一个 15 分钟照常再来。「今天不再提醒」到本地时间 0 点为止，重启程序也算数。
- 时间点从启动算起，每 15 分钟一个；电脑睡眠错过的不补。全屏应用上方也会出现。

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

窗口的位置、大小和置顶状态记在同目录的 `window.json`；「稍后提醒」「今天不再提醒」的截止时间记在 `reminder.json`。升级到新版本不会改动已有的 `data.json`，只会在打开时读取。

## 发版

版本号写在 `package.json` 的 `version` 里。提交之后推送同名的标签就是发版：

```sh
git tag v0.2.0 && git push origin v0.2.0
```

GitHub Actions（`.github/workflows/release.yml`）会在 Windows 和 macOS 上各跑一遍单元测试、冒烟测试（真实启动应用）和打包，核对产物后建立一个**草稿** Release，附上三个安装包。草稿只有仓库主人看得到，核对无误再发布：

```sh
gh release edit v0.2.0 --draft=false
```

想在 GitHub 的机器上试跑一遍而不发版，在 Actions 页面手动运行 Release 工作流即可，安装包会作为构建产物保留 14 天。

## 已知限制

- exe 没有代码签名，Windows 首次运行会提示“已保护你的电脑”，需点“更多信息 → 仍要运行”。
- 列表很长时，拖到边缘不会自动滚动。
- 搜索、标签、子任务、重复事项尚未实现。
- 自动化测试覆盖不到 Mac 上的真实按键（⌘C / ⌘V / ⌘Q 等，只能确认菜单项和快捷键绑定齐全）和全屏幕模式，改动这两块后需要手动试一下。
- 提醒卡片弹出时不抢焦点，这一点有自动化检查；但“点卡片上的按钮不会把 Quadrant 激活到最前面”在 Mac 上依赖系统的面板行为，自动化测不到真实的鼠标点击，改动这部分后同样要手动试一下。
