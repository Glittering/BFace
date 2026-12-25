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
