# Listener lifecycle and DSML loss — 2026-12-23

## Goal

Fix the two live reports from the user:

1. `开始监听` must only start listening. It must not automatically inject the prompt.
   `注入提示词` stays manual and only queues an injection in a listening session.
2. When DeepSeek shows a risk-check / sign-in (`/sign_in`) detour, returning to the same
   conversation must not clear the listener's conversation anchors or swallow an arriving
   DSML `final` message.

## Decisions

- Keep one session state machine. Remove the two hidden cross-triggers:
  `startListening -> pendingInject` and `injectPrompt -> listening=true`.
- A non-chat URL on the **same provider origin** is a detour, not a conversation switch.
  Ignore it while waiting; preserve `lastChatKey`, `seen`, `knownMessageIds`,
  `injected`, permissions and pending injection. A different origin still resets state.
- The API answers `not_listening` and the status says to start listening first when
  someone tries to inject outside a listening session.
- The prompt-selected conversation detection is still the anchor: same key resumes,
  a different chat key / root still resets.

## Verification

- Unit: `tests/test_ai_agent.js` — 50 passed (new A-41, A-42; A-7 updated).
- UI hint: README docs updated; widget hint now explains the two buttons.
- Full test suite, build/install, and a live ChatGPT/DeepSeek listener check remain.

## 11:48 Follow-up: anchor loss

- Root cause: DeepSeek's virtual list unmounts the seen anchor; the old
  `seenAnchor < 0 && replyBaselineHadMessages` branch then waits forever.
- Fixed with `expectReply` + `knownBefore` / `chatAcks` anchor handling; A-44.
  Full suite 162 files / 2747 passed; build/install verified; live run continued
  the DNS conversation to 3 handled steps and a user question.
