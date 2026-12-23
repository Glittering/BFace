# Progress

- 12:03 用户提出发送间隔设置和监听按钮是否还需要。
- 12:08 完成共享校验/抽样、设置持久化、主进程状态与等待、UI 输入和保存、
  index 接线；未动监听按钮。
- 12:09–12:11 新增/更新 tests；`npm test` 163 files / 2755 passed；README CN/EN 已补说明。
- 12:13 `node scripts/build_dmg.cjs` + verify_build 全绿；`install_app --force` 安装 3.5.2；
  恢复 10 个用户标签（原 agent 组已不存在，其页作为普通标签重新打开），当前 DeepSeek 为 tab 7 且激活。
- 12:15 实机打开面板，新增的「发送间隔 / 随机 ± / 保存」与提示显示正常；
  截图 `/tmp/bface-pacing-panel-open2.png`。
- 12:19 实机保存 5 / ±1：提示变为「每次发送前 4.00–6.00 秒随机」，
  `~/.ai-browser/ai_agent_settings.json` 为 `sendInterval:5, sendJitter:1`；
  截图 `/tmp/bface-pacing-saved.png`。随后在同一 UI 恢复 0 / 0，确认文件写回全零。
