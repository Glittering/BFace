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
