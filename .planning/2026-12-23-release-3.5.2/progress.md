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
- 01:26 — GitHub Release 资产上传完毕：arm64 dmg / x64 dmg / win32-x64 portable zip / linux-x64 tar.gz / SHA256SUMS.txt（均为 uploaded）。npm 两个包名已发布，等待 registry 索引。
- 01:32 — `release.cjs` 结束，退出码文件 `EXIT=2`：只有 MCP registry 失败（registry JWT `token_expired`，gh 的 `gho_` OAuth token 不被 MCP GITHUB token exchange 接受）。其余步骤通过；已装 App 3.5.2 的 shipped_ws PASS=22，技能副本 15，本机安装成功。
- 01:34 — 用 `mcp-publisher login github` 完成 GitHub device flow（代码 C2FD-A479，浏览器里以 Glittering 授权 MCP Registry Login (Prod)）后，`mcp-publisher publish` → Successfully published `io.github.Glittering/BFace@3.5.2`，EXIT=0；registry API 返回 3.5.2、status active、isLatest true。
- 01:35 — 最终核对：gh release v3.5.2（非 draft/prerelease）5 个资产均 uploaded；npm `@glittering0717/bface@3.5.2` 与旧名 `@glittering0717/ai-browser@3.5.2` 均为 3.5.2；/Applications/BFace.app 的 CFBundleShortVersionString=3.5.2；核对时 HEAD e05e59b（之后仅追加本段记录并提交文档），工作区干净。
- 01:36 — 页签恢复：7 个 human 标签（ChatGPT 激活、空白x2、DeepSeek、东方财富三页）+ 当前连接的 Agent 1 组 Vidleaf 标签；启动空白页已关闭。组对象随进程重启消失，原 group id 不能复用，Agent 1 组由 MCP 连接重建（同一 URL，新 group id）。
