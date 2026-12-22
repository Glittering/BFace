# Progress

- 2026-12-22 08:44 — 复现并定位三个问题（见 findings.md）。
- 08:44 — 改 `src/shared/ai_providers.cjs`（Qwen URL、ChatGPT hostGapLeft）、`src/preload/ai_agent_ui.cjs`（可见 header 优先 + connected 0×0 重挂 + gap）。
- 08:45 — 补测试：AI-2b `/chat`/`/chat/`、UI-10d gap 断言、UI-10e 可见 header 迁移。
- 08:45 — `vitest run tests/test_ai_providers.js tests/test_ai_agent_ui.js`：64 passed。
- 08:46 — `npm test` 全套 **159 files / 2715 tests passed**（`/tmp/bface-ux-fixes-tests.log`）。
- 08:46 — 提交 `87e0c7b`；构建 DMG 143.2 MB；verify（132/132 文件一致）和 `install_app --force` 通过。
- 08:47 — 按 `/tmp/bface-ux-tabs-before-build.json` 恢复 tab2–9，active=7，8 页全部 ready。
- 08:47 — 实机确认：Qwen `/chat` 的 host rect `[812.3,14,171.7,32]`；ChatGPT `/` host rect `[272,10,171.7,32]`、`marginLeft=12px`、父层是唯一可见 header。截图 `/tmp/bface-ux-qwen-newchat-fixed.png`、`/tmp/bface-ux-chatgpt-newchat-fixed.png`。
- 08:48 — 实机开面板确认：豆包操作页显示 `chatgpt_百度搜索`（不再是千问）；ChatGPT 显示 `Google 搜索`（仍是最近活动非 AI 页，规则如此，可点「换一个」）。截图 `/tmp/bface-ux-doubao-panel-fixed.png`、`/tmp/bface-ux-chatgpt-panel-target-fixed.png`。已把两块面板关掉，active 回到 tab7。
- 08:57 — 用户追加问题：ChatGPT 新聊天标签可见但真实鼠标点击没反应；定位为 header 的 Electron 拖拽区吞 click。
- 08:58 — `src/preload/ai_agent_ui.cjs` 的 `:host` 增加 `-webkit-app-region: no-drag`；`tests/test_ai_agent_ui.js` UI-10d/e 断言 shadow 样式含该声明。UI 专项 21/21 通过。
- 08:58 — 全套 `npm test` 159 files / **2715 passed**（`/tmp/bface-dragfix-tests.log`）；提交 `b1238ef fix(web-ai): 退出顶栏窗口拖拽区，修复 ChatGPT 标签点击`。
- 08:59 — 构建 DMG 143.2 MB、verify 132/132、install --force 通过（`/tmp/bface-dragfix-{build,verify,install}.log`）；恢复 9 个用户页签，active 新 tab8（原新聊天 tab10）。
- 08:59 — 实机 computed：tab7/8 host `webkitAppRegion=no-drag`，父 header `drag`；tab5 Qwen 仍挂好。截图 `/tmp/bface-dragfix-installed-chatgpt.png`。
