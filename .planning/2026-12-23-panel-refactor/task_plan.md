# BFace 监听面板重构 — 2026-12-23

## Goal

用户要求（2026-12-23）：

- 面板标题右上的监听状态与下一行「当前操作页」合并。
- 发送间隔上移，与两个操作按钮对调位置；改成「最小–最大」两个输入框，
  去掉「随机 ±」和保存按钮，失去焦点即生效。
- 操作双面、操作电脑缩小到一行，选中态不用红色。
- 按第一性原理与审美重构，让面板一眼看懂。本轮不动「开始监听 / 停止监听」按钮。

## Decisions

- header 右侧改为 `.panel-meta`：`未监听 · <当前操作页>`，状态仍由
  `.panel-state` 表示，标题超长省略；删掉独立的 `.target-row`。
- 顺序：标题行 → 状态条 → 发送间隔 → 间隔提示 → 双面/电脑权限行 →
  步数与提示 → 注入/监听按钮。
- 发送间隔是真正的 `min–max` 两个端点，整数分存储、按 0.01 秒等概率取点（含两端）。
- `change`（输入框失焦）即发送 `set_pacing {min,max}`；Enter 让输入框失焦，同样提交。
  不设保存按钮；校验错误时保留用户输入并显示错误。
- 两个权限从整行大红按钮缩成 28px 同行按钮，选中用蓝色勾选框（`aria-pressed`），
  弱化存在感但仍保留说明性 title。
- 设置文件写 `version:2, sendMin, sendMax`；读旧 `sendInterval/sendJitter` 时转换为
  `interval±jitter` 两端点，非法旧值回默认 0。

## Verification

- 全量 `npm test`：163 files / 2756 tests passed（`/tmp/bface-panel-refactor-tests.log`），
  输入框宽度 50→58px 以容纳 `3600.00` 后再次全量通过。
- 已提交 392cc4c，构建 3.5.2、verify_build、安装成功；已恢复 11 个用户标签。
- 实机验证完成：min=7/max=6 报错且不落盘；max=6 失焦立即写 v2 并更新提示；
  最终恢复 0/0，settings 为 `version:2, sendMin:0, sendMax:0`，默认提示恢复。
