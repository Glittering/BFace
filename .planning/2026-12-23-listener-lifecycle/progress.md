# Progress

## 2026-12-23 10:13–10:25

- Reported: auto-injection on 开始监听 makes start/stop confusing; DSML message was not
  consumed after a DeepSeek risk/sign-in detour.
- Evidence collected: panel screenshot in **已切换对话 · 请再次注入提示词**, DOM text
  parse = `final`, log shows `/a/chat/s/… → /sign_in` at 02:14:32Z.
- Implemented in `src/main/ai_agent.js`:
  - `startListening` no longer sets `pendingInject`/`pendingGoal`.
  - `injectPrompt` requires an already-listening session; otherwise returns
    `not_listening` with status `先点「开始监听」，再注入提示词`.
  - same-origin provider subpage (sign-in etc.) no longer resets conversation state;
    returning to the same chat keeps the anchor and sees the DSML reply.
  - after baseline, a leftover `正在准备监听…` status becomes
    `监听中 · 等你发消息` (when previously injected).
- `src/preload/ai_agent_ui.cjs`: hint says
  `先开始监听，再手动注入提示词`; while listening but uninjected it says
  `请手动注入提示词`; injected view keeps `监听不会因一次任务完成而停止`.
- Tests: added harness helper `beginListening`; updated A-7/A-32/A-37; added A-41/A-42.
  `tests/test_ai_agent.js` **50 passed**. Full `npm test`:
  **162 files / 2745 tests passed** (log `/tmp/bface-listener-lifecycle-tests.log`).
- README-CN.md / README.md updated to the same start → inject flow + detour behavior.
- Tabs before rebuild saved to `/tmp/bface-tabs-before-listener-lifecycle.json`
  (5 tabs: ChatGPT, DeepSeek active, two Aliyun pages, GitHub Copilot).

## Build, install and live verification (installed 3.5.2)

- Committed **bd04336** `fix(web-ai): 监听与注入解耦，登录中转不再清空对话锚点`;
  DMG built (143.5 MB, asar 136 files byte-identical), verified and installed.
  Logs: `/tmp/bface-listener-lifecycle-{build,verify,install}.log`.
- After reinstall, restored the 5 saved tabs (old→new: 2→2 ChatGPT, 3→3 DeepSeek
  active, 5→4 Aliyun console, 7→5 Aliyun DNS, 4→6 GitHub); mapping in
  `/tmp/bface-tabs-after-listener-lifecycle.json`.
- Live test on disposable DeepSeek root tab7 (separate from user's conversation):
  - Click 开始监听: page had 0 messages and empty textarea before AND after (1.2 s);
    panel showed `监听中 · 请手动注入提示词`, hint `请手动注入提示词`, button `停止监听`.
    Screenshot `/tmp/bface-listener-live-started.png`. No prompt was auto-injected.
  - Click 注入提示词: textarea got the 2323-char prompt, then it sent; at ~2 s the page
    had 2 messages, URL `/a/chat/s/908cca6d-…`, assistant replied `BFace ready`.
    Screenshot `/tmp/bface-listener-live-injected.png`.
  - Click 停止监听: panel `已停止监听`, hint `先开始监听，再手动注入提示词`; click
    开始监听 again: `监听中 · 等你发消息`, `再次注入`, and still only 2 messages.
    Screenshots `...-stopped.png` / `...-restarted.png`.
- Cleanup: closed test tab7, set DeepSeek tab3 active, reloaded ChatGPT tab2.

## 10:29 follow-up: last JSON on the user's conversation

- User pointed at `chat.deepseek.com/a/chat/s/4e1756c1-…`; 4 `.ds-message` nodes:
  step-9 get_tree result → act click → step-10 act result → assistant JSON
  `{"tool":"get_tree","args":{}}` (text includes the usual “已思考…json 复制 下载” wrapper).
- Current `parseListenableReply` returns `{kind:'tool', action:{type:'tool', name:'get_tree', args:{query:''}}}`
  for the exact innerText — the parser is not the problem.
- Screenshot `/tmp/bface-dsml-json-last.png` (10:28:47Z) shows widget **未监听**.
  Log: pid53135 shut down cleanly at 02:25:14Z (our `install_app --force`), pid63927
  booted 02:25:20Z; sessions are in-memory, so the listener did not survive the
  reinstall. The restored page therefore never saw this already-existing reply.
- To continue from this reply: 开始监听 → 注入提示词 again (the old JSON becomes
  baseline; a fresh prompt is needed). No code change; this was caused by the
  reinstall interrupting an active session, not by JSON parsing.

## 11:33–11:48 锚点被虚拟列表卸载后的 `已回填 evaluate · 等待回复`

- User screenshot: 当前操作页 云解析DNS控制台，已处理 10 步，状态
  `已回填 evaluate · 等待回复`；屏幕上的 JSON 已完整出现。再次滚动后
  `.ds-message` 只剩最新一条，其 id 为 21；它不在 `s.seen`，而
  `replyBaselineHadMessages` 为真，原循环在 `seenAnchor < 0` 分支永久 wait。
- Fix in `src/main/ai_agent.js`: session 加 `expectReply`；`deliverPrompt` 成功
  置 true，处理一条回复前清 false；`captureBaseline`、`resetConversationState`、
  `stopListening` 清 false。无锚点时仅当 `expectReply` 为 true 才用
  `replies.filter(id 不在本轮 knownBefore)` 认作新回复；有锚点时从该锚点起
  找候选（包含 chatAck 节点）。历史基线消息继续受保护，不重放。
- `tests/test_ai_agent.js` harness 加 `dropReply`；新增 A-44：基线旧回复被
  虚拟化移除→新 chat 回复被识别→同一 chatAck 作为锚点后 tool JSON 被执行。
  先用 HEAD 的旧实现验证 A-44 超时失败，再恢复补丁；ai_agent tests 52 passed，
  full `npm test` 162 files / 2747 tests passed (`/tmp/bface-anchor-fix-tests.log`)。
- DMG `/tmp/../dist/BFace-3.5.2-arm64.dmg` 143.4 MB；verify 136 files、install
  --force 成功（`/tmp/bface-anchor-fix-{build,verify,install}.log`）。
- 重装后重开同一 DeepSeek 对话并给 recent-tab 排序加温后，面板先呈现
  `未监听 / 当前操作页 云解析DNS控制台`。点开始监听：textarea 为空，
  状态 `监听中 · 请手动注入提示词`（不再自动注入）。点注入提示词后：
  1s 看到提示词进入 textarea；随后自动执行 `get_tree` 与 `act`，
  最终 OCR `已处理 3 步 / 监听中 · 等待你下一条消息 / 当前操作页 云解析DNS控制台`
  （截图 `/tmp/bface-anchor-fix-after-inject2.png`）。会话从原卡点继续，
  并接着向用户提出 A/B 域名方案问题。证明修复在实机上消除了卡死。
- 中间为避免目标误选 GitHub 页，曾关闭并重开 DeepSeek 标签：现在 tab8 是
  该对话（active），tab2 ChatGPT、tab4 阿里云首页、tab5 云解析DNS、tab6 GitHub。
