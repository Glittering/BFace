# BFace “经常掉登录状态”核查（2026-12-22 晚）

用户反馈：已经登录好的网页，再打开又要重新登录，要求确认 cookie 等是否正常。

## 结论

- **没找到 cookie 丢失/提前过期的证据。** 主公共池 1622 条 cookie 全部有 expiration，session 型 0 条；4 条公共池 cookie 也全部带 expiry。
- ChatGPT 的 `__Secure-next-auth.session-token*` expiry 到 2027-03-22；Doubao sessionid 到 2027 左右；Qwen XSRF 等 2028；Google 长生命周期 2028。关键站点的登录 cookie 都不是马上就要过期。
- **两次退出→重启后都没复现**：16:15 用户正常退出→21:50 我启动，ChatGPT/Qwen/Doubao/DeepSeek 页面都还是登录态（Gemini 是 Google 账号服务限制页，不是登录失效）；21:53 我执行 `ui.quit`→直接重拉后，ChatGPT 仍显示 Shicheng zhao、auth_state `logged_in:true`。两次都走了干净的 cleanup shutdown（error.jsonl 里 11 次 boot 全部对 11 次 shutdown，无 `previous_run_no_shutdown`）。
- 发现一条值得注意的历史异常：`2026-12-22T01:08:34Z`（09:08 CST）GPU/Utility 与 tab2–10+tabbar 的 renderer 全部 `child_process_gone/render_process_gone reason:killed exit_code15`，之后页面重新 DOM、heartbeat 仍 10 tabs；没有 boot/shutdown，也没有 BFace 的 macOS crash .ips。全渲染器被 SIGTERM 一次会重载页面、干掉内存态，**可能与“登录感掉了”有关**，但时间早于用户反馈、原因未定，需现场复现。
- 产品行为缺口：重启后页签不恢复（启动仅 `about:blank`）。用户看到空白页、再手动开网页，不等于站点的登录 cookie 丢了。
- 待用户补充：是哪个网站、重启后还是新标签/新窗口打开、是否每次必现。若只是某网站，优先查其服务端 session（cookie 只是 token）。

## Cookie 固化代码

`src/main/index.js:3325-3452` 已有此前修过的“退出前把 session cookie 延长到约 400 天后 flushStore”的机制：
- `persistOneSession(ses, budgetMs)`：`horizon=now+400d`、`isDurable=exp>now+7d`、对不 durable 的 cookie 逐条 `ses.cookies.set(details)`（保留 value/secure/httpOnly/path/sameSite；只有 leading-dot domain 带 domain），每 10 条让出 100ms，再 `flushStore()`。
- `cleanupAndQuit` 等 `persistSessionCookies(profilePool.list().map(r=>r.session))` 完成才 `_finishCleanup()`；`AI_BROWSER_COOKIE_FLUSH_MS` 默认 4000ms。
- 旁证：`aliyun-tx8` 命名档案的 `login_aliyunid_ticket` 等 expiry=2028-01-23 17:13:12（约 Dec19+400d），说明这套延长曾经作用于该档案。
- 未看到 main 公共池被 400d 延长（多数本来就是持久 site cookie）。`console.log('[index] persisted ...')` 不进 error.jsonl，没法从账本读每次固化数量；`/tmp/bface-cookiecheck-run.log` 重拉 stdout 只有 WS listening 一行。

## 本次操作

- 使用 `ui.quit`（非强杀）→ 2s 内端口恢复后重拉 BFace；启动仅 tab1 about:,再开 tab2 ChatGPT（active）验证登录。
- 验证期间开过的 Qwen/Doubao/DeepSeek/Gemini 四个 tab 随 exit 关闭；未保留用户会话的旧 tab 列表。
