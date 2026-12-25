# 提示（notice）通知的完整生命周期设计

日期：2026-12-25。目标：页面上的任何「给用户看的提示」在经过 BFace 操作后都能被 Agent 拿到，
且不依赖固定等待时长、不丢在 toast 停留的 3 秒窗口里。

## 第一性原理

提示是否出现是浏览器里的**状态**，不是「某次 RPC 的返回值」。通知只是提醒。
所以单一事实源必须放在 main 进程的 `page_observation` 变更日志（journal）里；
推送（`notice_appeared`）只负责低延迟叫醒，轮询（`ui.get_changes {since}`）负责不丢。
Agent 的通知接口必须带一个**游标**：拿到游标之前发生的提示由回执快照给出，
拿不到或之后才发生的由 `wait`/`get_changes` 追。任何「只在这一个动作响应里带」的方案
都会漏掉慢接口与用户手动操作。

## 现有事实（findings.md）

- DOM toast/aria-live 已进 journal，但新 toast 会让 `checkAction` 以 `unread_notice`
  拒绝下一次 `based_on` 动作；`browse_act` 回执却不带 notice；`context.errors` 只有 3.4 秒。
- `recent_notices` 取最后 10 条 `notice`，不按严重级，不按 document epoch，容易被
  `toast_pattern` 的 info 噪声挤掉。
- 原生表单校验气泡、JS 对话框、Shadow DOM 内提示、跨源 iframe 均未覆盖（前三个从未进 journal）。

## 覆盖矩阵

| 情景 | 产生 | 采集点 | 去向 |
|---|---|---|---|
| ElementUI / 任意 `role=alert,status`、`aria-live`、toast/snackbar/notification 类 | DOM 插入/文字变更 | `watcher.cjs` MutationObserver → `notice_appeared` | journal `notice` → `recent_notices`/`get_changes`/`ui.wait`/动作回执 |
| 同一元素文字从空变错误（旧 toast 复用） | characterData/childList | 同上（现有 `scanTextMutation`） | 同上 |
| hover 命中的 `toast_pattern` 静态文字 | 现有扫描 | 保留但降为低优先，不能挤掉 error/warning/success | `recent_notices` 排序后取前 10 |
| 原生表单校验（required/pattern/type/min…） | 浏览器 `invalid` 事件 + `validationMessage` | `watcher.cjs` document capture `invalid` | 合成为 `notice`，`source:'native_validation'`，`reason:'invalid_event'` |
| `alert()` | CDP `Page.javascriptDialogOpening` | `pm_dialogs._handleDialogOpening`，处理/自动回答后记入 | `source:'native_dialog'`，`severity`: alert→error / confirm→warning / 其他→info |
| `confirm()` / `prompt()` / `beforeunload` | 同上 | 同上（无论 accept/dismiss/auto/人工） | 同上；回执另有 `dialog`（既有） |
| Shadow DOM 内 toast（open shadow root） | MutationObserver 逐 root 监听 | `watcher.cjs` `attachShadow` + 初始全量 open root + 通知选择器深查询 | 同 DOM toast |
| shadow 内新挂载的 open root | `attachShadow` patch | 同上 | 同上 |
| shadow 内已有空容器、后续填文字 | characterData/childList observer 在该 root 上 | 同上 | 同上 |
| 被 hover 的 toast 文案 | 无 DOM 变更 | 不产生（低可信） | `toast_pattern` info，低优先 |
| 跨源 iframe / OOPIF | 各 frame 自己的 document | **未覆盖**（仅 top document + 同进程 open shadow） | 文档写明，不假装覆盖 |
| closed shadow root | 页面主动封闭 | **未覆盖** | 同上 |
| canvas/WebGL 绘制的提示、操作系统原生通知 | 非 DOM | **未覆盖** | 同上 |
| 页面 console.error / 未捕获异常 | 开发者信息，非用户可见 | **不采集**（不是提示） | 明确非目标 |

## 生命周期与调用点

1. **采集（renderer）**：`startTracking` 加 `invalid` capture 监听；给 document 及所有 open
   shadow root 调 `attachObserver`，并 patch `Element.prototype.attachShadow`（带 marker 防重装），
   `flushTracking`/`stopTracking` 时一起断开。导航 → 旧 document 销毁，新 document 重新开始。
2. **入账（main）**：`ai:event notice_appeared` → `_observationState` → `appendChange`
   → 广播 `notice_appeared`。JS 对话框由 `pm_dialogs._handleDialogOpening` 在
   auto 回答/人工排队时调用 `pageManager._recordObservationNotice`（同一 append+broadcast 路径）。
   对话框记录发生在「处理之后」仍算已发生；即使用户随后 dismiss，日志里也有。
3. **回执快照（action）**：`executeAction` 在**真正派发前**（probe/idle 窗口与 input gate 之后、进入 dispatcher 前）记住 `eventCursor`；
   动作完成后 `_attachActionNotices` 先 flush watcher，再把 `cursor>floor` 的 notice 以
   `notices` 放进回执，并带 `event_cursor`（最新日志游标）。guard 拒绝/无观察状态不伪造字段。
   这样跨过整个动作窗口（含 probe 的空闲窗口、动作后的 toast）都不漏，且只含本次动作产生的。
4. **等待（agent）**：`ui.wait {condition:'notice', since?, timeout_ms}` 轮询 journal 直到
   出现 notice 或超时；返回 `notice`/`notices`/`event_cursor`。`browse_wait` 转发 `since`。
   超时返回已看到的最后游标（或 `since`），绝不把「旧提示」当新提示。
5. **防误操作**：`checkAction` 继续把未读 error/warning notice 当 gate（`unread_notice`）；
   回执带出来之后 Agent 重读树（`focused_only`）再带 `based_on` 动作。info/success 不阻断。
6. **展示**：`recent_notices` 按 epoch 过滤 + 严重级稳定排序（同 severity 保序）；
   `observation.coverage` 用单一常量 `OBSERVATION_COVERAGE`，至少包含
   `main-document-and-open-shadow-mutations; native-validation-dialog; all-frame-document-navigation`。

## 为什么不这么做

- 延长 activit settle 等待到 2–3 秒：慢接口仍会漏，且每次操作都慢；游标是下界。
- 在 `browse_act` 里直接返回 `context.errors`：只覆盖到达时刻仍在 DOM 的提示，且依赖下一次 `get_tree` 的树文本。
- 只在前端保存提示：导航/刷新 context 重建即丢；journal 在 main，跨 document 保留。
- 改 `message_appeared` 旧通道语义：仍有 OB-2 与旧 skill 在用，保留为兼容层，新能力走 observation。

## 第二轮审计后的契约补充（2026-12-25）

第一版把提示定义为 journal 状态是对的；以下生命周期规则是第一版漏掉、本轮补齐的契约：

- **观测从 preload 起就在**。watcher 在 document 还是 `loading` 时即 `observe(document)`；
  `DOMContentLoaded` 做一次当前可见提示的初始扫描（含 open shadow root），由 700ms
  去重表防重复。`load` 永远不是依赖。启动完成才发 `observation_watcher_ready`。
- **观察是否有效必须可判断**。每份 document 带一个 `document_token`（bridge 启动时生成）；
  `ai:event` 顶层透传。main 侧主帧导航把 `watcher_ready=false`、`documentToken=null`；
  新文档 ready 才恢复。token 不匹配的旧文档迟到事件整体丢弃；没有 token 的旧 bridge
  保持兼容。子帧导航只递增 `documentEpoch`/`mainFrameEpoch`（documentEpoch 所有帧都涨，
  mainFrameEpoch 只有主帧涨），`recent_notices` 按 mainFrameEpoch 过滤。
- **等待超时不再裸报 false**。`ui.wait {condition:'notice'}` 只有在整段等待都看到
  `watcher_ready:true` 且没有 `history_truncated` / 读失败时才允许回 `satisfied:false`；
  否则 `satisfied:null, observation_status:'unavailable', last_error:'watcher_not_ready'
  | 'history_truncated' | ...`。与 `modal_appeared` 的"未知≠没有"同语义。
- **提示是状态，窗口要按动作切**。回执 `notices = 游标 > floor 的 notice`，floor 在
  probe/idle 与 input gate 之后才拍，等待期间的提示归 get_tree 的 `recent_notices`，
  不算到尚未派发的动作账上。动作之后迟到的提示由 `ui.wait notice` / `get_changes` 追。
- **静默阻塞也要留证**。manual/dismiss 策略下 `will-prevent-unload` 不 preventDefault、
  导航被页面真的挡住 → 记一条 warning notice（source `beforeunload`）；auto 放行不记。
- **误报也是丢通知**。`class*=message` 不是提示语义（聊天/邮件布局），已移除；
  `error-tip`/`alert` 类加入选择器，且 class/id 含 error/fail/denied 时严重级为 error，
  不要求文案里出现"错误/失败"。
- **无覆盖要说出来**。`observation.coverage` 的单一常量 `OBSERVATION_COVERAGE` 明示：
  `main-document-and-open-shadow-mutations; initial-visible-notices; native-validation-dialog;
  native-js-dialogs; beforeunload-block; all-frame-document-navigation`。
  这里只承诺 top document + open shadow root 的提示 DOM 采集；跨源 iframe、closed shadow、
  canvas/WebGL 绘制、OS 原生通知、`console.error` 不在覆盖内。
