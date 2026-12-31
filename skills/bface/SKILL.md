---
name: bface
description: >-
  BFace（双面，旧名 ai-browser）—— 真实、可见、带登录态、跑 JS、人可随时接管的浏览器。
  触发词：BFace、双面、bface、ai-browser、要打开网址、要操作网站。反向——不打开网址就别用我。
---

# BFace（双面）· bface

## 顺序：读树 → 点 id

```
browse_navigate {"url":"https://example.com"}
browse_get_tree {"subset":"interactive"}  // 不够再 full
browse_act {"action":"click","target":"e:a-3"} // target 只认树里的 id
browse_fill {"field":"商品标题","value":"新标题"}  // 改字段首选：回读 matched
```

改字段**首选 `fill`**：写值回读，`matched:false`=没存上；blur 表单再 `browse_act {"action":"blur"}` 后保存。**别用** `evaluate` 的 `el.value=`/`el.click()` 或外部工具改 DOM：绕过合成事件，提交仍是旧值（见 hard-pages.md）。

工具不在 = MCP 没配：要求用户注册 MCP（llms-install.md），别用电脑操作工具凑合。CLI：`bface call ui.get_tree '{"subset":"interactive"}'`

## 你的标签组

给你一页**空白工作页**；省略 `tab` 就打它，不碰用户的页。上限 8，用完 `browse_tabs {"op":"close","tab":N}`。多账号 `browse_tabs {"op":"new","profile":"a1"}` → `references/tabs.md`

## 状态与动作

- `type` 后保焦点（`focused_after`）；失焦 `action:"blur"`，双击 `click.count:2`，滑块 `setValue`。
- `role:"text"` 内容块可点（`actions` 仅提示），`get_value` 读全文（超长留 `value_fetch_ref`）；新页用 `opened_tab.id` 续（`keep_tab:true` 留原页）；`stale_ref`→重读树。

## 操作后看 effect_state

`committed` 继续｜`none` 换 target/重读树｜`unknown` 先重读树，盲试会提交两次。

## 卡住时

| 现象 | 先做什么 |
|---|---|
| 树里没有要点 | 等 `{"condition":"text_contains","text":"关键词"}` 再重读 |
| `target_not_found` + `stale_ref` | 页面变了 → 重读树拿新 id |
| `target_not_found` + `never_seen` | id 本身错 → 别重读，改参数 |
| 点了没反应 | `screenshot` 看画面；`network_list` 看请求 |
| 怀疑掉登录 | `auth_state` |
| 以上都不对 | `errors` |

## 需要人帮忙

登录扫码支付：请人操作，完了再读树；无 chat 工具，勿编密码。

## 按需深挖

- `references/tabs.md` 标签组/接管 · `references/cli.md` CLI 全量
- `references/hard-pages.md` 难搞页面/表单 · `references/network.md` 抓请求
- `references/tasks.md` 发文章/读正文 · `references/troubleshooting.md` 排查
