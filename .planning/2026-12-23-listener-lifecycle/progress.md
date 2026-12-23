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

## Pending

- Commit, build DMG, install, restore saved tabs.
- Live check on installed app: 开始监听 does not inject; 注入提示词 does; after
  stop/restart the state is predictable. Re-check DSML if a login-wall detour occurs.
- Update this file with the build/install/live results and final commit hash.
