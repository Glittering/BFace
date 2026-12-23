# Findings

## Live report (m11972, 2026-12-23 10:13）

User: “开始监听的时候会自动注入，我感觉这个设计有点问题。有时候中途关一下就乱套了。
输入是手动的，开始就是开始这样呢？” and “怎么又不认DSML了！”

## DSML is parseable; the listener lost the conversation anchor

- Screenshot `/tmp/bface-dsml-panel.png` (m12094, 2528x1396) shows the DeepSeek tab
  `/a/chat/s/4e1756c1-…`, chip 监听中, panel status **已切换对话 · 请再次注入提示词**,
  已处理 3 步. The last assistant message is raw text ending in
  `</｜｜DSML｜｜ parameter>…</｜｜DSML｜｜ calls>` (the user pasted one).
- `lastInnerText` is 727 chars, saved `/tmp/bface-last-dsml-text.txt`;
  `parseListenableReply(lastText)` returns `{kind:'final', action:{type:'final', text: ...}}`.
  The DSML V4 parser added earlier this morning is not the failure. (m12095–m12100)
- BFace DOM log at 02:14:32Z: DeepSeek tab3 moved `https://chat.deepseek.com/a/chat/s/4e…`
  → `https://chat.deepseek.com/sign_in`. Recent calls were 风控墙 (发送验证码); the page
  later came back to the same chat. Because the chat URL key vanished during `/sign_in`,
  `handleSpaConversationChange` took the `!key` branch, called `resetConversationState`
  (clears `seen` / `knownMessageIds` / `injected`, creates new `conversationTag`) and
  then baselined the old reply. The DSML message became history, never a new reply.
- Worst part: this was partly caused by the auto-inject listener prompt triggering the
  risk check and the auto-state change resetting the session without the user asking.

## Coupled controls (source read)

- `src/main/ai_agent.js:899-921` (before fix): `startListening` sets
  `pendingInject=true`, status `准备注入提示词…` when `!s.injected && !s.pendingInject`.
- `injectPrompt` (before fix): if `!s.listening`, set listening=true, baseline=true,
  epoch++, busy=false, then pendingInject. So clicking 注入 also silently starts listening.
- This makes one action do two things and makes the UI hint “注入后会自动开始监听” true;
  it also makes stop/restart interactions non-obvious.

## Fix

- `startListening`: no pending injection; toggles listening on. Initial status
  `监听中 · 请手动注入提示词` when not injected.
- `injectPrompt`: returns `{ok:false, error:'not_listening'}` and sets
  `先点「开始监听」，再注入提示词` unless listening. After injecting, send only prompt.
- In `ensureLoop`, after baseline, only a status left at `正在准备监听…` becomes
  `监听中 · 等你发消息`; the non-injected state stays “请手动注入提示词”.
- `handleSpaConversationChange`: when `chatKeyOf` is empty, if URL has the provider's
  origin but is not a chat URL (sign-in/settings/risk wall), return true **without**
  clearing `lastChatKey` or any state. Same chat key resumes with old anchors intact.
  Other-site URLs still reset; root/new chat behavior is unchanged.

## Tests

- `tests/test_ai_agent.js`: harness helper `beginListening()` = start + inject for the
  many existing “session is running” scenarios. Adapt A-7: inject after stop returns
  `not_listening`, status says to start, no send; then `beginListening` re-sends.
- New A-41: start alone → listening true, injected false, no send, status includes
  请手动注入; manual inject sends.
- New A-42: DeepSeek-style sign_in detour on same origin → `injected` & listening stay
  true, no 切换 status; return to same chat and reply with DSML final → consumed.
- `tests/test_ai_agent.js` now 50 pass; full test/install validation pending.

## Addendum 10:29 — unhandled JSON was a reinstall casualty

- Exact text from the user's last `.ds-message`:
  `已思考（用时 1 秒）\n\nLook at the dialog fields.\n\njson\n复制\n下载\n{"tool":"get_tree","args":{}}`.
  `parseListenableReply` parses it to tool `get_tree` with `args.query === ''`; no parser bug.
- At the time the app panel showed `未监听` (screenshot `/tmp/bface-dsml-json-last.png`).
  `error.jsonl`: old pid 53135 shutdown 02:25:14Z (install), new pid 63927 boot
  02:25:20Z. Listener session state is memory-only; a reinstall/restart discards it.
  After restoring tabs, the user's conversation page was loaded without a listener.
- Consequence for continuation: currently it can only be resumed by 开始监听 →
  注入提示词 (or a future persistence feature); the existing JSON will be baseline.

## 11:30 锚点丢失：虚拟滚动卸载已见回复

- 证据：用户截图（已处理 10 步 / 当前操作页 云解析DNS控制台 /
  `已回填 evaluate · 等待回复`）。`.ds-message` 虚拟列表在滚动后仅剩最新
  一条，`window.__bfaceMessageIds` 显示它 id=21；所以 `replies` 里没有
  `s.seen.has(id)` 的旧锚点。`replyBaselineHadMessages` 为真时旧实现
  `seenAnchor < 0` 直接 `await wait(pollMs); continue`，永远不消费。
- 正确状态边界：只有刚发过 prompt 或刚回填过工具结果时才预期新回复
  （`expectReply`）；这时新出现的未知 id 才可认作本轮回复。历史基线不能
  被当作新工具调用重放。chat 回复的 id 仍留 `chatAcks` 作为下一轮锚点，
  seen 回复同理。
- Live verification after reinstall: 点开始监听不注入（textarea 空）→
  手动注入 → 自动执行 get_tree、act → 面板 `已处理 3 步 / 监听中 · 等待你下一条消息`
  → 已接着提问 A/B 方案。安装的 3.5.2 包含此修复。
