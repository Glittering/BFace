# BFace MCP 捕获不到「顺丰电商标准快递不支持绑定发货」错误提示：定位

日期：2026-12-25
范围：只看现状、不改代码。现场实例：dev BFace（repo HEAD `ba00335`）端口 9223，tab 4 `嘉立创-PCB在线下单`（用户手工复现，20:10–20:13 的 `recent_calls` 只有 `ui.window`/`ui.list_tabs`，没有 MCP 的 `ui.act`）。

## 结论（一句话）

BFace 的观察层**已经**把错误 toast 记成了 `notice` 事件（`observation.recent_notices` / 变更日志的 `notice`，文本正确）；但 MCP 的 `browse_act` 回执不带 notice，`context.errors` 又只在 toast 存在于 DOM 的约 3.4 秒内才有；`traceId` 不在 DOM 文本里（只在 `window._msg_copy_*` 供复制），所以看起来「捕获不到」。

## 错误提示的页面机制（证据来自下载的页面 JS）

- `PcbPlaceOrder.expressTestOrderCarriageMoneyFn`：请求返回 `resultCode !== "200"` 时执行 `this.$message(e.errorMessage)`（`/tmp/bf-repro/express_fn.json`）。
- 页面重写了 `Vue.prototype.$message`（`app-6f02571b.cfc6c3fe.js`）：toast 是 ElementUI `Message`，`div.el-message.el-message--info[role=alert]`；可见文本只是错误文案；`traceId` 被拼进 `window['_msg_copy_<ts>']` 的复制缓冲（`${e}\ntraceId: ${t}`），DOM 只有一张 `alt="复制"` 的 img 和 `data-copy-id`，文本里没有 traceId。请求响应拦截器把 `j-trace-id` 存进 `window.__lastTraceId__`。
- 实测 toast 生命周期：add@8ms、remove@3441ms（`/tmp/bf-repro/toast_sim.cjs`）。

## 实测结果

1. 在 tab 4 调用真实页面包装 `c.$message('模拟错误提示：测试 toast 是否可捕获')`：
   - toast 在 DOM 时 `ui.get_tree`（656ms）的 `context.errors = ["模拟错误提示：测试 toast 是否可捕获"]`；整份 tree 文本里没有 traceId（`window._msg_copy_*` 过期即删）。
   - toast 消失后（>3441ms）`context.errors = null`。
2. 观察 watcher 确实抓到了同一条 toast：`observation.recent_notices` 里有 `{cursor:338, severity:"error", source:"aria_live", text:"模拟错误提示：测试 toast 是否可捕获"}`（另一条 cursor 340 是去重前再次触发）；toast 消失后仍在（`recentNotices` 取 `slice(-10)`）。`ui.get_changes {since:395}` 的 `events` 里也有 `type:"notice"` 带文本（cursor 400/405）。
3. `ui.diff` 在 toast 存活时能看到 `added: nodes.div~<错误文案>`；但 3.4 秒后 DOM 消失，diff 也就没有了。
4. `ui.act`（block click）回执只有 `{success, clicked_via, click_outcome, target, opened_tab, effect_state, retry, page_changed}`；`executeAction`/`applyProbe`/`withEffectState` 的代码里没有任何 notice/toast/errors 字段。实际 API 失败是点击后的异步响应，往往在 act 的 settle（约 0.5 秒）之后才弹 toast，act 回执不可能带出文案。
5. `recent_notices` 有噪声：测试期间页面 hover 产生了两条 `source:"toast_pattern", severity:"info", text:"SMT贴片 激光钢网"`，会占据仅 10 条的配额；错误事件可能被挤掉。

## 为什么「调用 MCP 看起来捕获不到」

- 直接看 `browse_act` 的回执：没有错误文案（第 4 点）。
- 下一轮 `browse_get_tree` 看 `context.errors`：toast 早已消失 → `null`（第 1 点）。
- 下一轮 `browse_diff`：要 3.4 秒内调用才看得到（第 3 点）。
- 文本其实还在 `observation.recent_notices` / `events`（第 2 点），但它不在 `context.errors` 里，且被 toast_pattern 挤占；`browse_get_tree {changes_since}` 需要传数字 `event_cursor`（传 observation 对象会得到 `invalid-cursor`）。
- `traceId`：DOM 文本与 `context.errors` 里没有；`window._msg_copy_*` 只在点击复制时有用，观察器不读取。若调用方是从「复制」拿到的 `traceId: ...`，BFace 目前任何回执都拿不到。

## 修复方向（未实施）

- 单一事实源用现有的 observation journal：`ui.act` 回执带上本动作开始时的 `event_cursor`（或之后 `changes` 里的 error 级 notice 摘要），下一轮 `get_tree changes_since` 就能看到 `notice` 事件；同时把最近的 error 级 notice 投影进 `context.errors`（去重、带 cursor），而不是只放在 `observation.recent_notices`。
- `recent_notices` 按严重级优先，别让 `toast_pattern` 的 info 占满 10 条。
- 不靠延长 act 的固定等待：API 慢时仍会错过，且拖慢每次操作；用 journal + cursor 才是从底层模型解决。
- traceId 要另找来源：响应头 `j-trace-id`（network monitor 是否保留 response headers 待确认）或复制缓冲；不要指望 DOM 文本。

## 未做 / 待确认

- 未修改任何源码，未提交代码。
- 用户复现时的 MCP 调用回执没有留档（当时日志里无 ui.act 调用），上述结论由页面内复现 + 源码路径推出。

## 第一版实现（工作区，尚未提交）

`design.md` 是这一版的契约。实现范围：`page_observation` journal 作为唯一事实源；
`get_tree` / `ui.get_tree` 带 `recent_notices`、`event_cursor`、`watcher_ready`；
`ui.act` 等动作回执带 `event_cursor` + 本次派发后入账的 `notices`（游标是下界）；
`ui.wait {condition:'notice', since?}`；`based_on` 动作前遇到未读 notice 拒绝；
`context.errors` 保留并补上 cursor；原生 JS 对话框（alert/confirm/prompt）也入 journal。

## 第二轮：从第一性原理审计生命周期（2026-12-25 21:14）

用户要求：各种提示情景是否完全覆盖、给 agent 的通知接口生命周期/调用位置是否正确。

### 发现并要修的缺陷

1. **watcher 在 DOMContentLoaded+100ms 才启动**（`src/preload/bridge.cjs:295-305`）。
   页面加载阶段、DOMContentLoaded 前就出现/消失的 toast/alert 永远看不到；SSR 直接渲染的
   可见 alert 没有 DOM 变更，也不会产生事件。→ 启动即追踪（preload 时 document 已存在，
   `observer.observe(document, …)` 在 loading 时也可用），并在 DOMContentLoaded 对当前可见的
   提示做一次初始扫描（已有元素 + open shadow root），靠 `emitNoticeOnce` 去重。
2. **beforeunload 静默拦截导航没有通知**（`page_manager.js:5570-5576`）。
   manual/dismiss 策略下 `allowUnload` false → 不 preventDefault → 导航被静默取消，agent
   只看到"点了没反应"。→ 未放行时把一条 warning notice 记入 journal；放行时不记（没有可见提示）。
3. **unguarded 动作的 noticeFloorCursor 拍在 probe/inputGate 之前**（`page_manager.js:4543`）。
   探针空闲窗口（1.5s）期间出现的提示会被算进这笔动作的回执，违反"只取本次派发之后入账"。
   → 移到 `if (gate)` 之后、进入 dispatcher 之前（与 guarded 分支一致）。
4. **`ui.wait {condition:'notice'}` 把"观察器没就绪/历史被截断"报成 `satisfied:false`**
   （`ws_server.js:1404-1455`）。没有 watcher 时 journal 必然为空，false 是在断言"没出现"。
   → 与 modal_appeared 同语义：从未有完整观察或请求区间被截断 → `satisfied:null,
   observation_status:'unavailable'`；确实完整观察过且没出现才是 false。
5. **子帧导航会冲掉主文档的 recent_notices**（`page_observation.cjs:190-199, 226-235`）。
   广告/支付 iframe 每次导航 documentEpoch+1，recentNotices 过滤掉旧 epoch → 主页面刚弹的
   错误提示从 `get_tree.observation.recent_notices` 消失。→ 增加 `mainFrameEpoch`（只有主帧
   导航才递增；documentEpoch 仍按所有帧递增，保留既有保守失效语义和 OB-IPC-2 断言），
   recentNotices 按 main_frame_epoch 过滤。
6. **旧文档的迟到事件会被记到新 document epoch**。did-frame-navigate 已递增 epoch，但旧
   renderer 在途的 notice/observation 事件随后到达，main 侧只能按 webContents 认，无法分辨，
   会被当成新页面的提示。→ bridge 每个文档生成 `document_token`，所有 `ai:event` 顶层带上；
   main 侧 ready 时记录 token，observation 事件 token 不匹配即丢弃；主帧导航后清空 token
   直到新文档 ready。旧 bridge/旧测试无 token 时保持兼容（state.documentToken 初始 undefined）。
7. **`class*=message` 被当成提示语义**（`watcher.cjs:151-158`），聊天页每条 `.message`
   流式文本都会变成 notice_appeared（Doubao/客服/邮件站）。且 NOTICE_SELECTOR 不含
   class*=alert / error-tip → 新增的 wrapper 子树里的表单校验提示会漏。→ 去掉泛化的
   `message` 词；选择器补 `alert`、`error-tip`/`error_tip`/`errortip`/`errorTip`。

### 判定为有意保留（不修）

- guarded 动作遇到任何未读 notice（含 success/info toast）都要重新 get_tree：显式的
  "先读后动"契约，宁可多一次读，不让 agent 在没看见提示的情况下继续点。
- 子帧导航仍让基于旧树的 `based_on` 失效（document_replaced → 重新读树）：保守但安全；
  只是 recent_notices 不再被它清空。
- 相同文本 700ms 内去重、journal 上限/单批 32/每页 1000：有界性是硬约束。
- 原生 beforeunload 的 CDP `javascriptDialogOpening` 在 Electron 45 里通常不会出现；
  主路径是 will-prevent-unload，dialog 分支保留作防御。

## 第二轮代码落地（2026-12-25 21:34）

第一轮改动从未提交（HEAD=7af580f 只是 `.planning` 文档提交，reflog 无压缩摘要里那句
commit 哈希）；本轮把两轮一起提交。以下每条对应上一节的缺陷编号：

1. `src/preload/watcher.cjs`: `startTracking` 在 `document.readyState === 'loading'` 也
   立即 `observer.observe(document, MUTATION_OPTIONS)`；`initialScanListener` 常驻
   `DOMContentLoaded` 做一次 `scanInitialNotices(emit)`（含 open shadow root、700ms 去重），
   `whenReady` 在 listener 之后/已 ready 时调用；`stopTracking` 移除 listener。
   `src/preload/bridge.cjs:305` 起 `startWatchers()` 立即调用（不再等 DOMContentLoaded），
   ready 仍等 watcher 完成。`watcher.cjs:151` 邻居语义删除 `message`，补 `alert`、
   `error-tip` 等；`noticeFromElement` 的 severity hint 含 class/id（error/fail/denied 等
   → error）。`window.__BF_NOTICE_COVERAGE__` 取共享 `OBSERVATION_COVERAGE`。
2. `src/preload/bridge.cjs`: 每个文档 `const DOCUMENT_TOKEN = ...`（crypto.randomUUID 退
   时间戳+随机）；`sendEvent` 每个 `ai:event` 顶层带 `document_token`。`src/main/page_manager.js`
   `_observationState` 保存 `documentToken: undefined`（旧 bridge 兼容）、`watcherReady:false`；
   did-frame-navigate 主帧清 token/ready，新 ready 事件 `state.documentToken = token`；
   `ai:event` 的 watcher_ready/notice/observation 事件若 `state.documentToken` 与事件
   `document_token` 不同则 return。token 不匹配的 ready（旧文档迟到）也被忽略。
3. `src/main/page_manager.js` will-prevent-unload：`dialogPolicy.allowUnload({policy})` 为真
   → `event.preventDefault()` 放行；否则 `_recordObservationNotice` 记 warning
   source=beforeunload reason=beforeunload text=`Navigation was blocked by the page beforeunload handler`。
4. `src/shared/page_observation.cjs`: `addNotice`/observation 事件同时记 `document_epoch`；
   主帧导航（`main_frame !== false`）`state.mainFrameEpoch += 1`；`recentNotices` 只留
   `main_frame_epoch === state.mainFrameEpoch` 的 notice；`appendDocumentReplacement` 带
   `main_frame_epoch`；`getChanges` 返回 `cursor: state.eventCursor`；`noticesSince` 导出。
5. `src/main/page_manager.js` executeAction：guarded floor 改在 `observationGuard`/probe
   通过并 `touchTab` 后、进入 dispatcher 前；unguarded floor 在 `if (gate) return` 之后；
   `_withInputViewRevealed` 仍只包 dispatcher；dispatch 失败 catch 仍用同一 floor 附回执。
6. `src/main/ws_server.js` `ui.wait`：notice 分支保存 `last = await _flushObservationWatcher`
   ，`noticeObserved` 只有 `last.ready === true && last.truncated !== true && !last.error`
   才算有效；遇到这些异常或无 watcher 就返回 `satisfied:null, observation_status:'unavailable',
   last_error: last.reason || last.error || 'watcher_not_ready', notices:[], event_cursor`。
   `src/main/mcp_server.js` 的 browse_wait/browse_get_tree 结果原样透传 observation/notice。
7. 测试：`tests/test_state_tracker.js` 增 ST-OBS-011..014（replace/epoch/severity）、
   `tests/test_page_observation.js` 增 PO-032/033、`tests/test_page_manager.js` 增
   OB-PM-10、OB-IPC-4/5、`tests/test_ws_handlers.js` 增 W-NOTICE-5/6/7、
   `tests/test_pm_dialogs_module.js` 增 dialogNotice 导出/映射。
   `tests/test_api_budget.js` 预算 17800→18300 并写明 2026-12-25 理由（新 API 契约）。

验证证据：
- `npx vitest run tests/test_state_tracker.js tests/test_page_observation.js tests/test_page_manager.js tests/test_ws_handlers.js` → 486 tests all pass；新增后专项 5 文件（含 pm_dialogs）中的修复测试 OB-IPC-4、ST-OBS-014、W-NOTICE-6 通过。
- `npx vitest run tests/test_api_budget.js` → 14/14 pass。
- 全量 `npx vitest run`（/tmp/bf-vitest-full-round2b.log）：164 passed files / 2832 passed tests；仅 `tests/test_system_shell.js` 的 S-5/S-6/S-7 在 165 文件并发下超时失败（expected false to be true / JSON parse of empty stdout），单独 `npx vitest run tests/test_system_shell.js` → 8/8 pass。该文件本轮未改，判定为全量并发下的环境 flake，不是回归。
- `.planning/2026-12-25-bface-toast-visibility/design.md` 已补第二轮契约与覆盖边界。
