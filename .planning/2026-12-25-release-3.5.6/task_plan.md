# v3.5.6 全平台发布 — 任务计划

## 背景

v3.5.5 已完成：代码修复、全平台构建（darwin-arm64 / darwin-x64 / win32-x64 /
linux-x64）、GitHub Release、本机安装、shipped_ws 22/22。唯一未闭环是 npm：
`npm publish` 返回 202，但 registry 持续 404；重试得到 `E409 Cannot publish over
previously staged version "3.5.5"`，`npm stage list` 为空。MCP registry 因 npm
版本不可见而无法注册。

## 方案

- 按 npm/cli#9889 的恢复路径，把同一份代码 bump 一个 patch 版本重新发布。
- 版本已 bump 到 3.5.6 并已 commit/tag/push，GitHub Release 对象已创建；用
  `node scripts/release.cjs --resume --platforms=darwin-arm64,darwin-x64,win32-x64,linux-x64
  --notes=.planning/2026-12-25-release-3.5.6/release-notes.md --no-install` 补齐
  4 平台构建 → asar 校验 → Release assets → npm publish → 旧包名 → MCP registry。
- 之后：`gh release edit v3.5.6 --notes-file ...` 补 Release 正文；优雅停止已安装的
  3.5.5 → 安装 3.5.6 → 恢复 5 个标签 → shipped_ws 验收 → 核实 npm/MCP。

## 验收

- [ ] npm `@glittering0717/bface@3.5.6` 200，legacy 可见
- [ ] MCP registry `mcp-publisher publish` 成功
- [ ] Release assets 齐全（4 平台 + SHA256SUMS）
- [ ] 本机 Info.plist 3.5.6，shipped_ws PASS=22
- [ ] planning/证据落盘并提交推送
