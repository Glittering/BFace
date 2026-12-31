# BFace Agent 深入参考

> 原 README 里的 Agent / 实现层深入章节迁到这里：回执契约、效果判定、页面能力探测、Canvas、读取边界。
> 面向需要判断回执可信度、处理复杂页面、或基于工具二次开发的读者；普通安装、日常使用与运营部署看 [README-CN.md](../README-CN.md) / [README.md](../README.md)。
> 状态：参考（与代码冲突时以 [SPEC.md](SPEC.md) 与源码为准）。最后核对：2026-12-31。
> 工具名 / 参数以 [src/main/mcp_tools.js](../src/main/mcp_tools.js) 为准，WS 方法以 [src/main/ws_server.js](../src/main/ws_server.js) 为准。

## 1. 回执要诚实地读（ER-008 四条契约）

四条契约，防止“读失败”伪装成“页面没内容”，也防反向：

**`context.sources` 是唯一的来源权威。** 每个成功的 `ui.get_tree` 都带 `context.sources`，逐来源（`tree`、`dom_context`、`ax_context`）给出精确 `status`（`not_requested | complete | failed | timed_out`）与有界 `reason_code`（`bridge_read_error | ipc_error | deadline_exceeded`）。`fields` / `stats_fields` 列出该来源完整观察到的内容（否则为空）；`merged_fields` / `merged_stats_fields` 只列真正从 DOM 合并进 AX 的键。

- DOM 上下文采集失败**不会**拖垮已经到手的树：树照常返回，`read_ok` 降为 `false` 并带固定 `read_error`（`tree-read-failed` / `context-read-failed`）；异常原文一个字都不进回执。
- 桥级读取彻底失败时，兜底树的 label 固定为 `[error: tree extraction failed]`。

**`modal_appeared` 是 DOM-only，读失败是未知、不是阴性。** `ui.wait` 的 `condition:'modal_appeared'` 只看 DOM 上下文的弹窗候选，AX 弹窗证据不满足它。结果区分“确认不存在”和“没能观察”：

- 有过至少一次完整 DOM 观察：`satisfied: true|false` + `observation_status: "complete"`；瞬时失败轮计进 `read_errors`。
- 从未完成任何完整观察：`satisfied: null` + `observation_status: "unavailable"` + 封闭的 `last_error`（`bridge_read_error | ipc_error | deadline_exceeded`）——**绝不**返回 `satisfied:false`。

**`browse_auth_state` 从不把读失败转成“未登录”。** 失败时精确返回：

```json
{ "ok": false, "tab": 1, "logged_in": null, "read_status": "failed|timed_out",
  "reason_code": "bridge_read_error|ipc_error|deadline_exceeded",
  "error": "Authentication state unavailable" }
```

没有 `url` / `auth_wall` / `evidence` / `verdict` 字段。`logged_in:null` 是未知；只有真实的登录墙 / 会话证据才会给出 `logged_in:false`。

**`page_coverage` 量不了时给 `null` 而不是 0。** 有可用树、完整 DOM 分母、四个数值输入（`text_chars`、`same_origin_chars`、`shadow_chars`、`canvases`）和已知 frame 贡献时，报告实测比例；否则返回 `{ratio:null, percent:null, unmeasurable, hint}`，其中 `unmeasurable` 恰为 `tree_unavailable`、`dom_context_unavailable` 或 `coverage_stats_missing`（外加既有 canvas 情形）。`null` 是未知，不是 0，也不能推出任何百分比档位；`ui.capabilities` 会把它透传成 n/a。

`context.modals` 是**源特定**的：DOM 记录来自 DOM 提取（`header` 可选，只认 `aria-label` / `aria-labelledby`）；AX 记录只来自可访问性 dialog（`header` 只认节点可访问名；零按钮的语义弹窗照样保留，形状 `{header, buttons:[]}`）。两张表永不合并、永不配对。

## 2. `effect_state` 与失效引用诊断

`browse_act` 的每个结果都带显式判定，不用猜输入有没有到页面上：

| `effect_state` | 含义 | `retry` |
|---|---|---|
| `committed` | 已派发并被页面确认 | `no` |
| `none` | 可证明什么都没发生（没有这个目标、参数错、CDP 不通） | `safe` |
| `unknown` | 无法证明什么都没发生（超时、粘贴已派发但从未被消费、半段按键序列） | `verify_first` |

默认是 `unknown` 而不是 `none`：浏览器判断不了时就说判断不了。`unknown` 结果还附一句 `effect_hint`。盲目重试 `unknown` 就是重复提交表单——先重读页面。

目标找不到时，结果会带 `stale_ref` / `ref_epoch` / `tree_epoch` / `ref_diagnosis`，因为“没有这个目标”藏着三种非常不同的情况：

- `ref_diagnosis: "stale"` —— 取引用之后页面被重读过（`ref_epoch` < `tree_epoch`）。重新读树拿新引用；重试旧引用只会继续失败。
- `ref_diagnosis: "never_seen"` —— 这个引用从未出现在任何一次树读取里。重读也没用：值写错了（拿了可见文字当 `data-ai-id`）、拼错了、或拿了另一个 tab 的引用。
- `ref_diagnosis: "present_in_tree"` —— 在树的当前读取里，但 DOM 找不到：iframe、shadow root 或已脱离的节点。

三种情况都报 `effect_state: "none"`（什么都没发生）并带 `retry: "verify_first"`：没有副作用，但重复同一调用没有意义。

## 3. `browse_diff`：证明操作真的发生

工具回报 `success` **不是**“发生了什么”的证据——点击可能落在一个无视点击的元素上，拖拽可能被应用弹回原地，按键可能进了一个随后自己清空的输入框。每次写入都应包在 snapshot / diff 对里：

```js
const base = await browse_diff({ operation: "snapshot", js: "app.graph.serialize()" });
await browse_act({ action: "click", target: "e:button-25" });
const d = await browse_diff({ operation: "diff", snapshot: base.snapshot });
// d.verdict === "changed"
// d.changed_paths → [{ path: "nodes[7].widgets.steps", from: 20, to: 21, reason: "value" }]
```

- `verdict` 显式给 `"changed"` / `"unchanged"`，而不是让你从某个可能构造错的空数组里推“什么都没发生”。
- 每条变更带 `path` 和**前后两个值**，可以核对为什么变。
- 数组按**下标逐元素**比较，不按集合：移动一个节点表现为 changed 条目，而不是“删一个 + 加一个”（看起来像两个事件而不是一次重排）。
- 浮点噪声有容差（`201354.48743718592` 与 `...1859` **不**算变更），真实的 22 单位坐标位移算。
- 省略 `js` 时做**站点无关的 DOM 快照**——每个元素的 role / label / value / disabled / size 加上页面可见文本；不需要逐站点 JS，纯 `<div>` 状态文字的变化也能抓到。
- 省略 `js` 时还会对应用挂在 `window` 上的**数据模型**做指纹：Canvas 渲染的应用 DOM 是一张静止照片——拖节点、改控件只会重绘 `<canvas>`，元素遍历什么都看不到，纯 DOM diff 会对一个确实发生的写入回答 `unchanged`。ComfyUI 的文档化写入路径（`node.widgets[].value`）对 DOM 的改动是零字节；有指纹后同一写入表现为 `model.fp`（节点数变化时还有 `model.count`）。指纹只读（从不调用 `loadGraphData` 这类加载器），并且按“读得回来的候选”选择，而不是按“名字看起来最像”的选择；库命名空间会被跳过。
- `rearm: true` 把基线推到下一条 diff 之后，方便循环“断言没变化”；`forget: true` 丢弃基线。
- 表达式抛错、缺 id、跨 tab 比较都会显式报错，绝不退化成空快照（那会让之后所有 diff 都报 `unchanged`，是把所有验证变成假绿的唯一失败形态）。

## 4. `browse_capabilities`：先问页面该走哪条路

在不熟的站点上即兴发挥之前，先问它。一次调用返回：语义树规模与 role/action 直方图、canvas 数量、同源 iframe 及其内部大小、应用挂在 `window` 上的对象（按形状自动识别：`.graph` / `._nodes` / `getState` / `serialize`）、它已经调用过的 JSON 端点，以及**带证据的推荐路线**：

- `L1_structured_data` —— 应用暴露了自己的模型；把整张图当 JSON 读写。
- `L2_semantic_tree` —— 足够多的元素，可以按 role/label 找目标并用 `data-ai-id` 驱动。
- `L3_pointer_gestures` —— 只用于没有结构化路径的部分（拖节点、画连线、滚轮平移/缩放），之后一定跟 `browse_diff`。

它还会明确点出陷阱：“正文在跨进程 iframe 里”或“有 7 个 canvas 但只有 17 个语义元素——别再拿坐标去点 canvas 画出来的东西，去找数据模型”。

## 5. 省来回的调用要点

- `browse_get_tree` 接受 `subset: "interactive"` 省掉纯布局分支、`mode: "diff"` 只回上次读取之后出现/消失的节点、`ax: true` 走可访问性层（链接会带 `url`）。
- **`type` 追加，`setContent` 替换。** `type` 在光标处写（`params.at`: `end` 默认 / `start` / `cursor`），所以“插一个话题标签再继续写正文”成立；整段重填用 `setContent`（或先 `clear`）。
- `browse_act` 的 `action: "get_value"` 是**只读**取元素全文的方式——树的 `value` 在 200 字符处截断。
- **指针手势是一等公民**：`drag`、`press`、`wheel`。Canvas / 白板 / 可排序 UI 建在它们之上，`evaluate` 替代不了——合成 `PointerEvent` 驱动不了用 Pointer Capture 的框架（在 React Flow 画布上实测节点位置变化恰好是 0,0），所以它们走 CDP 受信输入。
  - `drag`：`dx`/`dy`、`to_x`/`to_y` 或 `to_target`（拖到另一个元素上）。`from_anchor` / `to_anchor`（`left`/`right`/`top`/`bottom`/`center`）抓取某一侧——优先该元素的连接柄，**但只有连接柄真的可命中时**（见 §7）。`from_x`/`from_y` 从裸坐标点起手（平移空白画布），此时不需要 `target`。
  - `press`：`key`（`Delete`、`Escape`、`ArrowRight`、`Enter`… 或 `"Meta+a"` 这样的组合键），或 `keys` 传序列。删节点、撤销、取消选择都只有键盘路径。
  - `wheel`：`delta_x` / `delta_y`，加 `hold: ["Control"]` 做画布缩放。**`browse_scroll` 做不到这个**——它调 `window.scrollBy`，无限画布完全无视。
  - 拖拽结果会报 `drag_from` / `drag_to` **以及**每个点上实际坐着哪个元素（`from_at_id`），当按下落在**另一个**元素上时带 `warning` + `start_hit_target: false`——视觉重叠看起来和“拖拽没反应”一模一样。
- **`actions` 由行为推断，不从 `role` 推。** 计算样式是 drag 光标 / 有 `draggable="true"` / `cursor: pointer` / 有 `onclick` 的元素会带上 `drag` / `click`，即使它的 role 是 `group`。没有这条时，满屏 `role: group` 的 canvas 节点会报 `actions: []`，Agent 根本看不出它们可交互。
- `browse_network` 从标签打开那一刻起就捕获请求，**含 POST 请求体**，不用订阅；请求头默认脱敏（`authorization` / `cookie` → `[REDACTED]`），要看传 `include_sensitive_headers: true`。

## 6. Canvas：读绘制调用，不是像素

语义树把 `<canvas>` 报成 `role: canvas` 就完了——没有文字、没有像素。`browse_canvas` 的做法**不截图**：把记录器注入页面主世界，包裹 Canvas API，截获绘制调用本身。

canvas 是代码画出来的，代码本来就知道画了什么。`fillText` 直接交出字面字符串——**canvas 里的文字不需要 OCR**：

```jsonc
// browse_canvas(operation: "read", canvas_id: "canvas:nav-…:frame-main:1")
{
  "kind": "2d", "readability": "semantic",
  "texts": [
    { "seq": 2, "method": "fillText", "text": "确认支付",
      "bounds_canvas": { "x": 20, "y": 40, "width": 120, "height": 30 },
      "style": { "font": "20px sans-serif", "fill_style": "#000000" } }
  ],
  "regions": [ { "seq": 3, "kind": "rect", "method": "fillRect", "bounds_canvas": { … } } ]
}
```

记录器是 **tee**，从不接管：先调原生 API（`Reflect.apply(original, …)`），再在自己的 `try/catch` 里记录。记录失败永远改变不了返回值、异常、`this` 或绘制顺序。

两个要知道的边界：

- **钩子在该页第一次加载之后才装上**，那次初始加载期间画的东西收不回来。`browse_canvas(operation: "configure", reload: true)` 带钩子重载并拿到完整历史（根因：新建标签页上 await 的 CDP 命令会挂起，安装必须等 `did-finish-load`）。
- **WebGL 不透明。** 顶点、纹理、着色器无法反推业务含义，文字通常是字形图集。这类 canvas 标 `opaque` 而不是瞎猜；只有这时 `operation: "capture"` 才返回 canvas 区域的 PNG（默认关、显式调用、花的是你 Agent 的视觉 token）。

**它默认关闭。** 包一层 `getContext` 是页面一眼能看见的痕迹——一次 `Function.prototype.toString.call(HTMLCanvasElement.prototype.getContext)` 就知道 canvas API 被改过。所以开法分三档：单页按需 `browse_canvas(operation: "configure", reload: true)`；按域 `AI_BROWSER_CANVAS_HOOK=example.com,excalidraw.com`（含子域）；全站 `AI_BROWSER_CANVAS_HOOK=1`（v2.4 及以前的默认，也是被风控注意到的那档）。

## 7. 读取与交互的已知边界

- **`node.value` 在 200 字符处截断。** 这是我们的限制，不是 CDP 的。截断时节点带 `value_truncated: true`、`value_full_length` 和可直接调用的 `value_fetch` 提示——用 `browse_act(action: "get_value")` 分页读。
- **密码字段不暴露值**，只给 `value_sensitive: true`。语义树会整棵喂进 Agent 上下文，不该携带秘密。
- **`js_error` 对所有 tab 广播**（每个事件带 `tabId`），顺序和下标不保证；按 `tabId` 过滤。
- **“连接柄”只有在真实指针能命中时才用。** 很多站点把连接柄画成 `pointer-events: none` + `opacity: 0` 的装饰；锚定在它上面会按到节点主体，所以解析器会用 `elementFromPoint` 自检，并**回落到元素边界中点、报 `via: "edge"`**。看到意料之外的 `via: "edge"` 就是诚实的答案：该处不能拖拽连线。
- **`ui.scroll` 是文档滚动。** 它执行 `window.scrollBy`，对 canvas 编辑器、地图、图表是空操作；那种页面用 `ui.act{action:'wheel'}`。
