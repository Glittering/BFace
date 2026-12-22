# 进度 — v3.5.2 全平台发布

- 00:02 — 完成发版前状态检查，保存用户页签；开始全量测试。
- 00:17 — 全量单测 162 files / 2741 通过；全量 e2e 44 项失败（31 套件 / 1045 断言）。
- 00:20 — 直接复现 smoke 5 项失败；发现给目标页 `set_active_tab` 后 31 项全过 → 定位到
  后台页 `setVisible(false)` 后受信输入被丢。
- 00:26 — 加入 `_withInputViewRevealed`（输入期间临时 show、finally 恢复），smoke 31 PASS；
  补 PM-60。全量 e2e 重新运行中，日志 `/tmp/bface-e2e-after-reveal.log`。
- 00:41 — 全量 e2e 31 套件 / 1059 断言，剩 audit AU-D5（下载路径沿用旧预期）与 paint P4
  （对隐藏的白屏 tab 做像素自检，A 模型下应看活动页）两项失败；分别修 e2e 预期与激活/后台
  选择并补 SPEC 说明。单套复跑：paint 26 PASS、audit 35 PASS。
- 00:43 — 全量单测 162 files / 2742 通过；启动全量 e2e 重跑。
- 00:54 — 全量 e2e 通过：31 套件 / 1059 断言 / 0 失败。准备提交修复与文档，然后发版。
