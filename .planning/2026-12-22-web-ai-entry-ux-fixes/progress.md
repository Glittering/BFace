# Progress

- 2026-12-22 08:44 — 复现并定位三个问题（见 findings.md）。
- 08:44 — 改 `src/shared/ai_providers.cjs`（Qwen URL、ChatGPT hostGapLeft）、`src/preload/ai_agent_ui.cjs`（可见 header 优先 + connected 0×0 重挂 + gap）。
- 08:45 — 补测试：AI-2b `/chat`/`/chat/`、UI-10d gap 断言、UI-10e 可见 header 迁移。
- 08:45 — `vitest run tests/test_ai_providers.js tests/test_ai_agent_ui.js`：64 passed。
- 08:46 — `npm test` 全套 **159 files / 2715 tests passed**（`/tmp/bface-ux-fixes-tests.log`）。
- 待办：git commit → build_dmg/verify/install → 实机验证 → 清理。
