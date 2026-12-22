# 默认浏览器：系统看不到 BFace

## 证据

- `/Applications/BFace.app/Contents/Info.plist` 没有 `CFBundleURLTypes`；同机能作为默认浏览器出现的 App（Tabbit Browser、豆包）都有 http/https 的 `CFBundleURLTypes`。
- `NSWorkspace.shared.urlsForApplications(toOpen: https://example.com)` 的列表里有 Safari、Tabbit、豆包、Chrome for Testing，没有 BFace。这说明缺失项不是 UI 文案、也不是“设置默认”按钮缺失。
- macOS 的“默认网页浏览器”选区按 Info.plist 声明的 URL scheme 由 Launch Services 筛选，CFBundleDocumentTypes 只管文件。根因是打包后的 Info.plist 没声明 http/https。

## 决定

1. 在构建产物 Info.plist 增加 `CFBundleURLTypes`：`[{CFBundleURLName:'Web site URL', CFBundleURLSchemes:['http','https']}]`。统一常量放 `scripts/lib/macos_browser_info.cjs`。
2. 不能只改 plist 不接链接：`app.on('open-url')`（macOS 已运行时）和 `second-instance` 的 argv（Windows/Linux、macOS 二次启动）把 URL 交给同一个 `queueExternalUrl` → `drainPendingExternalUrls`，`pageManager.newTab(url)` 打开为普通 human tab（默认会激活），然后恢复/聚焦窗口。
3. 早期 `open-url` 可能早于 `app.whenReady`/`createWindow`：先排队，`createWindow()` 后立刻 drain。启动仅有的空白 start tab 如果仍在，则在打开外部 URL 后关掉，免得留下一张空页。
4. 只接受 http/https；忽略 flags、文件路径、其他 scheme、重复项。`externalUrlsFromArgv` 单测钉住。
5. build_dmg 生成后插 plist；verify_build 缺 URL types 就 fail，防止以后产物回退成“不认浏览器”。安装后还要 lsregister 再查 NSWorkspace 列表。

## 修改

- `src/shared/external_url.js`（新）：`externalWebUrl`, `externalUrlsFromArgv`。
- `src/main/index.js`：import；`pendingExternalUrls` 队列 + `queueExternalUrl`/`drainPendingExternalUrls`；`second-instance` 取 argv；新增 `open-url`；whenReady 的 createWindow 后 drain。
- `scripts/build_dmg.cjs`：`installBrowserUrlTypes()` + 调用。
- `scripts/verify_build.cjs`：校验 Info.plist 的 CFBundleURLTypes 同时包含 http/https。
- `tests/test_external_url.js`（新）：URL 规范化/过滤/argv，及 macOS URL types 常量。

## 已验证 / 待验证

- 单测 `tests/test_external_url.js` 4 passed；`npm test` 161 files / 2732 passed（`/tmp/bface-default-browser-tests.log`）。
- 待做：构建安装，`NSWorkspace.urlsForApplications` 是否出现 BFace；用 argv 或 `open -a BFace https://...` 触发 single-instance/open-url 真的新开 tab；确认“系统设置→默认浏览器”列表出现 BFace。

## 冷启动验证：一开始的“open 不开”是测试环境假阳性

- 之前 `open -a /Applications/BFace.app URL` 起不来、无 boot 日志，曾怀疑 mcp_server / LaunchServices / plist。真正原因：DSH 的 bash 环境里带有 `ELECTRON_RUN_AS_NODE=1`，`open` 传给被启动进程；Electron 因此按 Node 运行，见 `bad option: -psn_...`，不会走 main/index。
- 用 `env -u ELECTRON_RUN_AS_NODE open -a /Applications/BFace.app 'https://example.com/?bface_open_env_clean=1'`：1 秒内 9223 起来，tab2 = Example Domain active；证明冷 LaunchServices + open-url 链路通过。
- 用户从 Finder / Dock / 系统“默认浏览器”启动不带这个开发环境变量，不受影响。恢复用户 7 个页签（旧2 ChatGPT→新3 active、旧3→4、旧4→5，旧5→6，旧6→7、旧7→8、旧8→9）。
- 注意：`open` 不传 URL 的冷启动此前失败同样由这个 env 解释，不是产品缺陷。
- `/private/tmp/bface-default-browser-tabs-restored.json` 存了恢复映射。

## Windows / Linux 默认浏览器登记（23:56）

- Windows「默认应用 → Web 浏览器」不读安装包 manifest，只看当前用户注册表：`HKCU\Software\RegisteredApplications` 登记能力键，能力键在 `HKCU\Software\Clients\StartMenuInternet\BFace\Capabilities`，`URLAssociations\http|https` 指向 ProgID `BFaceHTML`；同时注册 `HKCU\Software\Classes\BFaceHTML`（URL Protocol、DefaultIcon、shell\open\command）。
- Linux 看 XDG desktop entry：`${XDG_DATA_HOME:-~/.local/share}/applications/bface.desktop`，`MimeType=x-scheme-handler/http;x-scheme-handler/https;`，`Categories=Network;WebBrowser;`。不写 `text/html`，因为目前不处理本地 HTML 文件；不是装好即默认，仍需用户在设置里选。
- 平台副作用放在 `src/main/default_browser.js`：Windows 用 HKCU `reg.exe`（无提权），Linux 写 per-user .desktop 并 best-effort `update-desktop-database`；打包版 `app.whenReady` 里在 `createWindow` 后调用；开发态不登记，避免把 node_modules/electron 填进系统选项。
- 纯数据/引号/参数/路径都在 `src/shared/default_browser.js`，跨平台单测 `tests/test_default_browser.js` 7 passed；全量 `npm test` → 162 files / 2741 passed。本机 macOS，无法实跑 Windows/Linux UI 验证；按平台 API 正确性做单测 + 语法 + import 测试。
- 同一份二进制移动位置后首次启动会重写 .desktop / 重新登记 registry 的 exe 路径；与 macOS 的静态 URL type 声明不同。
