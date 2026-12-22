# Progress

- 22:59 用户要求适配 ChatGPT；已加载 bface skill，建 goal。
- 23:00 新增 tab 14 测试标签，页面加载成功（未登录）。
- 23:01 探测 DOM、截图 `/tmp/bface-chatgpt-initial.png`。
- 23:01 可信输入短 prompt 并点击发送；页面进入停止生成但无回答。
- 23:03 记录发现至 findings.md；下一步诊断发送行为。
- 23:09–23:20 多次复测：网络慢/中断，POST conversation/prepare 长期 pending，
  最终 ERR_SOCKET_NOT_CONNECTED；不能继续拿这段时间做成功流程判定。
- 决定：先把可静态确认的 provider 配置/测试设计做完，并持续重试网络；
  等页面正常后再拿真实响应 DOM 与截图回传结果收尾。
- 23:24 网络恢复，成功获得未登录 ChatGPT 对话（tab12 `/uc/<uuid>`），
  拿到 user/assistant/streaming 的真实 DOM；已记录 findings。
- 23:32 第二次发送观察流式：pending-* id → uuid、data-message-streaming →
  data-message-complete，约 16s 完成。接下来改 provider、reader 的 id 属性支持、测试。
- 23:37 已实现 provider/reader/UI 锚点/浮框高度/登录提示与对应测试；全量测试启动中。
- 23:38 全量 159 files/2711 tests passed；README 更新；commit `c86ec7e`；
  build/verify/install 成功，恢复 8 个用户标签。
- 23:40 实机 widget 挂载到 ChatGPT header；开电脑操作、注入基线成功。
- 23:42 自动发送后 ChatGPT 返回 Bad Request（400）：JS 填 textarea 只让按钮 enabled，
  点击时原生 form POST，不是 React 发送。实测可信 UI 点已 enabled 的按钮也一样。
- 00:00 设计并实现根因修复：ChatGPT `trustedInput:true`；通用 `need_type` 分支覆盖
  React textarea。测试适配后 provider 42 passed（曾因注释反引号使模板串语法坏，
  已修复）。
- 00:14 可信输入后自动发送仍 Bad Request；逐段检查后发现主进程可信分支只
  insertText 未 blur（ui.act type 的 blurAfterInput 才是此前成功差异）。
  在 buildAutoSendScript 的 alreadyFilled 分支做通用 blur 提交；聚焦测试通过，全量
  159 files / 2711 tests passed。下一步：commit → 重 build/install → live 复测。
- 00:20–00:31 blur 修复已 commit/rebuild/install，自动发送仍 400。
- 00:32–00:52 公共匿名身份刷新/重开仍失败；新建无痕标签连续两条消息成功，
  定位为共享匿名身份状态，不是代码。自动发送动作从 setContent 改回 type。
- 下一步：更新日志、全量测试、commit、build/install，用全新无痕身份做端到端验证。
- 00:54 全量 159 files/2711 passed；commit `be1f5a6`；build/install 成功；恢复
  用户标签 2–10；无痕 1 自动注入仍 400。
- 01:00 关闭无痕 1，开无痕 2（~private-2）；手动 `ui.act type` + 点击仍 400。
  发现 `_inputViaCdp` 在多行文本间发送 Enter（ChatGPT 回车会发送）→ type 切换
  有风险；`be1f5a6` 的成功证据有身份混淆。回退 type 切换，全量 2711 passed；
  待 commit。匿名 ChatGPT 目前持续 400，等限额恢复或登录后再做最终实机验证。
- 01:03 回退 commit `a31e0d4`；rebuild/verify/install 成功；恢复用户原 8 标签
  （2–9），清理测试标签与本地服务器。剩余：匿名 ChatGPT 限额恢复或登录后补
  自动发送→监听端到端实机验证。
- 01:05 打开 ChatGPT 登录弹窗；Google 登录跳到 accounts.google.com 要求输入
  邮箱，没有可用账号，未继续。已把 tab7 留在登录弹窗，等用户登录。
- 08:18 用户已登录 ChatGPT 并回复“已登录，可以继续”。页面 layout 完全变为登录态新版：
  contenteditable ProseMirror 输入、header 三段 slot、`data-turn-response=answer` 消息。
- 已补函数级选择器（union 匿名 + 登录）、idAttributes 数组、header 新锚点、图片 input。
  AI-1/AI-6e/A-2f/UI-10d 新增，聚焦 provider 43 passed、agent 46 passed、UI 20 passed。
  下一步：全量测试 →  commit → build/verify/install → 实机端到端。
- 08:24 全量 159 files/2714 passed；commit `e41168d`；build/verify/install 成功并恢复
  用户标签（装后 ChatGPT=tab8）。登录态实机：注入→自动发送→回复成功；
  read_page 工具调用→结果回填→final 成功。computer screenshot 截图成功但
  attachment 因逗号 CSS union 被 `refShapeError` 拒绝而 screenshot_attached:false。
- 已改为单个 `input[type="file"][accept="image/*"][multiple]` 并更新断言，
  provider 43 passed；待全量测试 → commit → build/install → 复验 screenshot 回传。
- 08:29 全量 159 files/2714 passed；commit `4dfb5c4`；build/verify/install 成功，
  恢复用户 8 标签（ChatGPT=tab7），保持登录态。
- 08:32 实机端到端：注入→自动发送成功；read_page 返回 Google 搜索并 final 回填；
  computer screenshot 第二次附截图成功：工具结果 screenshot_attached:true，ChatGPT final
  “screenshot_attached 为 true”，会话 DOM 出现图片附件。证据截图
  /tmp/bface-chatgpt-attachment-proof.png（已读）。
- 08:34 清理：停止监听（未监听）、电脑操作关闭、关闭面板；最终截图
  /tmp/bface-chatgpt-attachment-final.png。用户标签 2–9 与 ChatGPT 当前对话保留，
  无测试标签、无本地测试服务器。工作区仅 `?? AGENTS.md`。任务完成。
