# Progress — BFace 监听面板重构

- 12:31 CSS 重构：header 改为 panel-meta；发送间隔单行；权限按钮 checkbox 行。
- 12:32 SHADOW_HTML 与 render 改为 `sendMin/sendMax`、新错误提示、新按钮文案。
- 12:33 更新 `tests/test_ai_agent_ui.js` UI-2/6/7/7b、`tests/test_ai_pacing.js` P-1..P-4、
  `tests/test_ai_agent.js` A-45/A-46 到 min/max 语义。
- 12:35 聚焦测试：pacing 4、agent 54、providers 44 通过；UI 初次 2 个文案断言因
  HTML 缩进空白失败，改为 `.textContent.trim()` 后 UI 22 全过。
- 12:40 全量 `npm test`：163 files / 2756 tests passed（`/tmp/bface-panel-refactor-tests.log`）。
- 12:41 发现 50px 输入框在 `box-sizing:border-box` 下装不下 3600.00，宽度改 58px；
  重跑全量仍为 163 files / 2756 tests passed。
- 12:42 提交 392cc4c（12 files）。`build_dmg` → BFace-3.5.2-arm64.dmg；verify_build
  138 个源文件逐字节一致；install_app --force 成功，恢复 11 个用户标签。
- 12:44 实机打开 tab7 新版面板，布局/权限行/标题合并正常；关闭 shadow 不能进
  ui tree，改用 host 坐标点击聚焦输入。
- 12:49 实机写入 max=6.00 → Tab 失焦后磁盘立即写 `version:2 / sendMin:0 / sendMax:6`，
  提示「每次发送前等待 0.00–6.00 秒」。
- 12:50 实机写入 min=7.00 后失焦 → 红字「最小间隔不能大于最大间隔」，磁盘保持
  0/6；改回 0.00/0.00 → 磁盘 `version:2 / sendMin:0 / sendMax:0`，提示恢复默认。
