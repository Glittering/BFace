# 发版前状态（2026-12-23 00:02）

- `HEAD`：`69fb5b0`（main），`origin/main` 落后 80 个提交（`0 80`），remote `origin=github.com:Glittering/BFace.git`。
- 已有 tag：`v3.5.1`（远端 tag 存在）；`package.json` version 3.5.1，npm latest 3.5.1；下一个 patch = 3.5.2。
- 认证：`gh` 已登录 Glittering（repo/workflow 等 scope），`npm whoami` = glittering0717，`mcp-publisher` 在 `/opt/homebrew/bin/mcp-publisher`。
- 关键问题：release.cjs 前置检查 `git status --porcelain` 必须为空；工作区有未跟踪 `AGENTS.md` 和 3 个本地 e2e 探针（不属于本次提交），将用 `.git/info/exclude` 仅本地排除。
- 发版脚本：`scripts/release.cjs`：bump 5 处版本 → 发版闸门/全量测试 → commit/tag → push main/dev/tag → gh release → 全平台打包+verify_build → 上传 Release 资产 → npm publish → MCP registry → mac 安装 → 技能同步 → 已安装 App e2e。
- `--platforms=darwin-arm64,darwin-x64,win32-x64,linux-x64` 是四平台列表；win NSIS installer 若本机无 Rosetta 可跳过，只发 portable zip。
- 发版前保存了 7 个用户页签到 `/tmp/bface-release-3.5.2-tabs-before.json`：tab3 ChatGPT active、4/6 空白新标签、5 DeepSeek、7-9 东方财富三页。
- `npm test` 上次结果（v3.5.2 变更后）162 files / 2741 passed；e2e:all 还需本轮实跑。
- 现行 e2e：`npm run e2e:all`，自起隔离端口（BASE_PORT 9410），包含 29+ 套件（smoke、capabilities、network、canvas、modeldiff、audit、nav、focus、interact、upload、view、readcov、window_open、dialog、wrapper、paint、layout、shot、download、multiagent、background、input_routing、icon、app_model、security、contract、lifecycle、profile 等）。

## 2026-12-23 00:27 e2e 44 项失败的共同根因：后台 WebContentsView `setVisible(false)` 后 CDP 受信输入被丢

- `d20b28e` 的 A 模式让非活动页 `setVisible(false)`；旧的 `_inputGate` 只会用
  `Emulation.setFocusEmulationEnabled` 把 `document.visibilityState` 骗成 `visible`，
  以为这样 CDP 输入就收得到。实测不够：
  - `e2e/smoke_ws.cjs` 的 OF-1/OF-3：`ui.act click` 回执 `success:true clicked_via:cdp-click
    click_outcome:dispatched`，但 `document.activeElement` 是空、click handler 计数 0。
  - RE-1/2/3：`setContent` 回 `success:false` / `Input not verified — please re-read the tree and retry`；
    textarea 期望 12 字符实际 2（只写进中文，ASCII 丢了）；ProseMirror/CE 同样。
  - 探针：失败后 `document.visibilityState:hasFocus` 已是 `visible:true`，重试仍然无效。
  - 给冒烟脚本在点击/输入前加 `ui.set_active_tab` → smoke 31 PASS 0 FAIL。说明根因是目标页
    不在可见视图，不是选择器或时序。
- 修法：`_withInputViewRevealed(tid, action, fn)`。只对 `trustedInputAction` 且 `tid !== activeTab`
  的动作，在真正 `_executeActionInner` 期间（`withDeadline` 内）把目标 view 临时
  `setVisible(true)`，`finally` 立即 `setVisible(false)`；若动作中该 tab 成了 activeTab
  则不隐藏。叠放顺序不动，活动页仍在最上层；activeTab 不变。`_inputGate` 仍照旧检查。
- 证据：`AI_BROWSER_PORT=9411 node e2e/smoke_ws.cjs` → **PASS=31 FAIL=0**（`/tmp/bface-smoke-reveal.log`）；
  新增 `tests/test_page_manager.js` PM-60（输入期间必须 visible、结束/抛错恢复、非受信动作不揭示）。

## 2026-12-23 00:41 全量 e2e 剩两项：都是 A 模型后测试没跟上

- `_withInputViewRevealed` 后跑全量 e2e（`/tmp/bface-e2e-after-reveal.log`）：31 套件 / 1059 断言，
  **仅 2 项失败**：audit AU-D5、paint P4。
- **AU-D5**：断言下载落在 `<userData>/<tabId>/audit-download.txt`，而 `bafa3233` 起默认落点
  已是系统“下载”目录。修法：`e2e/audit_ws.cjs` 用 `AI_BROWSER_DOWNLOAD_DIR` 指向本次
  `AI_BROWSER_USER_DATA` 下的独立目录（和 download 套件同一办法），断言路径与文件名都在该目录；
  后清掉误落 `/Users/Zhuanz/Downloads` 的两个测试文件。
- **Paint P4**：`ui.new_tab` 在已有活动页时默认隐藏（`ff408be`）；白屏页 `whiteTab` 从未
  `show:true`，P2/P3 偶有旧帧，P4 导航后隐藏视图没有帧 → `no-frame`。但 A 模型本来就只让活动
  页进入合成（`d20b28e`），像素自检应针对用户正在看的页。修法：`whiteTab` 创建时
  `show:true`；P5 改为检查真正的后台白屏 tab `other` 没有自动 `paint`（之前竟在查 `whiteTab`）。
  另在 docs/SPEC.md 补 A 模型告示：后台 `paint_check` 可能 no-frame，需要像素证据先
  `ui.set_active_tab`；后台输入靠 `_withInputViewRevealed` 临时 show。
- 独立复跑：`AI_BROWSER_PORT=9501 node e2e/paint_ws.cjs` → **PASS=26 FAIL=0**
  （`/tmp/bface-paint-9501-after.log`）；`AI_BROWSER_PORT=9502 node e2e/audit_ws.cjs` →
  **PASS=35 FAIL=0**（`/tmp/bface-audit-9502-after.log`）。仍须重跑全量 e2e 与 npm test。

## 2026-12-23 00:54 全量闸门已绿

- 全量单测：162 files / **2742 passed**（`/tmp/bface-v352-unit-after-fixes.log`，EXIT=0）。
- 全量 e2e：31 套件 / **1059 断言 / 0 失败**，EXIT=0
  （`/tmp/bface-v352-e2e-after-fixes.log`）。之前两处失败已分别用修代码/修陈旧断言解决：
  后台受信输入走 `_withInputViewRevealed`（功能 bug），A 模型后仍在后台做像素自检的测试
  改为活动页（测试期望）；审计下载用隔离目录，不再靠用户真实 Downloads。

## 2026-12-23 01:34 MCP registry 续期失败与补救

- `mcp-publisher publish` 返回 401 `token_expired`。release 脚本的自动续期拿 gh CLI 的 OAuth token（`gho_`）走 `MCP_GITHUB_TOKEN`，服务端明确不接受：需要 `ghp_` / `github_pat_`，或交互 `mcp-publisher login github`。
- 在 BFace 浏览器完成 GitHub device flow（/login/device → 8 格代码 C2FD-A479 → “MCP Registry Login (Prod)” Authorize）后，mcp-publisher 本地会话更新；再执行 `mcp-publisher publish` 成功，registry API 确认 `io.github.Glittering/BFace` 3.5.2 active/isLatest。
- 综上：发版所有产物已上线，只是 release 脚本的 MCP 自动续期路径对当前 gh 认证方式不可用；它退出 2，但手工重登后续发布通过。

## 2026-12-23 01:36 重启后的页签恢复

- 普通标签通过 ui.new_tab group=human 恢复，id 重新分配为 3–9，active ChatGPT=3，状态 ready。
- 进程重启后 agent 组消失；旧 group id 不能 newTabInGroup（group_not_found）。用当前 MCP 连接 browse_tabs new 恢复 Vidleaf 页到新的 Agent 1 组（URL 相同）。标签内容恢复了，但组的会话身份/上限设置由新连接决定。
