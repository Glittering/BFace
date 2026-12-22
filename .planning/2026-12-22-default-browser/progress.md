# Progress

- 23:38 — 用户报告 BFace 不在「默认浏览器」选项里。查 Info.plist（无 CFBundleURLTypes）、对比 Tabbit/豆包、用 NSWorkspace 列表确认 BFace 不在候选中。
- 23:40 — 设计并实现：plist URL types + `open-url`/argv → external URL queue → `pageManager.newTab`。build_dmg 注入 plist，verify_build 硬校验；新增测试。
- 23:42 — 单测 4 passed，`npm test` 161 files / 2732 passed。下一步：commit → build → install → NSWorkspace 与真实链接打开验证。
- 23:49 — 排查冷 open 失败：最终定位是测试 shell 的 `ELECTRON_RUN_AS_NODE=1` 被 `open` 传入；`env -u` 后冷启动成功。
- 23:49 — `env -u ELECTRON_RUN_AS_NODE open -a ... https://example.com/?bface_open_env_clean=1` → port 1s 起来，tab2 加载 Example Domain active。
- 23:50 — 恢复 7 个用户页签（ids 3–9），active=3 ChatGPT；无测试页残留。`
- 23:55 — 追加 Windows / Linux：`src/shared/default_browser.js`（纯注册描述 + .desktop 生成）、`src/main/default_browser.js`（HKCU reg.exe 写入 / per-user desktop + update-desktop-database）、`src/main/index.js` 打包版首次启动登记、`tests/test_default_browser.js` 7 项。
- 23:56 — `npm test` 162 files / 2741 passed（`/tmp/bface-default-browser-winlinux-tests.log`）；Windows/Linux 尚无真机验证（当前只有 macOS）。
- 23:58 — 交叉构建：`node scripts/build_linux.cjs` → `dist/BFace-3.5.1-linux-x64.tar.gz`（134.8 MB）；`node scripts/build_win.cjs` → `dist/BFace-3.5.1-win32-x64-portable.zip`（167.8 MB）。两份 asar 的依赖自洽 99 包，并确认都含 `src/main/default_browser.js`、`src/shared/default_browser.js`；日志 `/tmp/bface-defaultbrowser-build-{linux,win}.log`。未在 Windows/Linux 真机运行，系统设置 UI 仍需那边验收。
