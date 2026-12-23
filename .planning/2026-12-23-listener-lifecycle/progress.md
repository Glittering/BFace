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
