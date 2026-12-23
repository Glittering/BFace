# Progress — DeepSeek V4 DSML 未识别

## 2026-12-23

- 09:41 用户贴出 DSML 原文（m11681），问为什么没识别。
- 09:42 用 `parseListenableReply` 复现：返回 `chat`。对照旧 V3.2 token 形态，确认是未覆盖的 V4 `tool_calls/invoke/parameter` + mangled `calls` 形式。查了 V4 编码器与 pi-dsml。
- 09:43 在 `src/main/ai_agent_protocol.js` 添加 `dsmlAttr`、`parseDsmlV4ToolCalls`，接入 `parseListenableReply`；在 `tests/test_ai_agent.js` 加 `A-2h`。
- 09:44 聚焦 A-2h 通过；`npm test` 162 files / 2743 tests 全绿，退出码 0。
- 09:45 写 `.planning/2026-12-23-dsml-v4-compat/{findings,progress,task_plan}.md`，准备提交。

- 09:46 提交 `32e4cdd fix(web-ai): 支持 DeepSeek V4 DSML 工具调用`，并回复根因。
- 09:55 用户同意 DMG 更新安装，要求重启后回复当前打开的各个页面。先存 `/tmp/bface-tabs-before-dsml-rebuild.json`：3 个 human 标签（ChatGPT `/c/6b2a...` 标题“等待目标”；DeepSeek `/a/chat/s/4e17...` 标题“等待用户说明目标 - DeepSeek”，原 active；GitHub Copilot task 63577...）。
- 09:56 构建 `dist/BFace-3.5.2-arm64.dmg`（143.4 MB）；verify_build 通过（asar 内 136 个 src 文件逐字节一致）；`install_app.cjs --force` 安装并重启成功。
- 重启后启动只剩 tab1 空白页；按存档重建 3 个页签为 tab2/3/4（映射见 `/tmp/bface-dsml-restored-tabs.json`），关闭 tab1，激活 tab3（DeepSeek）。三个页全部 ready，标题与 URL 与重建前一致。

## 当前状态

- 已提交、已构建并已安装到 `/Applications/BFace.app`（3.5.2）。
- 当前 open tabs：2 ChatGPT（等待目标）、3 DeepSeek（等待用户说明目标 - DeepSeek，active）、4 GitHub Copilot task。
- 尚未发版（未改 GitHub Release / npm；仅本地 DMG 更新安装）。
- 10:00 用户问“提示词也优化了吧？”（m11882）。重写 `buildAgentPrompt`：3086→2295 字，只留 `{"tool":"工具名","args":{...}}` 的 json 代码块这个 canonical 形状；提醒不要输出 DSML/XML 或平台 tool_calls；同步改 retry / tool-result 文案。A-1 更新并断言 `<2500`，全量 162 files / 2743 passed（`/tmp/bface-prompt-tests.log`）。
- 10:02 重新构建安装同一版本的 DMG（143.4 MB，verify 136 个 src 文件一致）；重启后恢复 3 个页签（tab2 ChatGPT 等待目标 / tab3 DeepSeek 等待用户说明目标，active / tab4 GitHub Copilot task），全部 ready，标题 URL 与重启前一致。

## 10:43 — V4 `args` JSON 单参数包又漏了

- 用户贴出 `act` / `js` 两条被漏的 DSML（m12494）。在 tab3 的 `.ds-message` 上实测，
  最新的 `js` 回复长度 351，`parseListenableReply` 得到 `invalid / empty_js`。
- 两种写法：`<parameter name="args" string="true">{"action":"click","target":"e:button-236"}</…>`
  和 `<parameter name="args" string="true">{"js":"…"}</…>`。旧解析器把 `args` 当作
  普通参数，`args.js` 取不到 → `empty_js`。属 V4 DSML 参数封装形状的缺口。
- 加 `unwrapDsmlArgs`，识别单参数 `args`/`arguments` 的整包 JSON 对象，再走
  `parseNamedToolCall`；平铺参数不变。A-2h 增加两个真实失败形态；实机原文现在解析为
  `evaluate`，`js` 原文完整。`npm test` 162 files / 2745 passed
  （`/tmp/bface-dsml-args-tests.log`，EXIT 0）。
- 实机截图现为 `监听中`，整段 DSML 留在回复里、未被消费。已存档 5 个页签
  `/tmp/bface-dsml-args-tabs-before.json`（2 ChatGPT 、3 DeepSeek active、4/5 阿里云、6 GitHub），
  下一步：提交、构建/安装、恢复页签并实测。
- 10:46 提交 `273dc2c fix(web-ai): 解析 DeepSeek V4 DSML 的 args JSON 包`；
  构建 `dist/BFace-3.5.2-arm64.dmg`（143.3 MB），verify 136 个 src 文件逐字节一致；
  `install_app.cjs --force` 安装并重启。页签存档实际有 5 个（2 ChatGPT、3 DeepSeek active、
  4 控制台首页、5 云解析 DNS、6 GitHub Copilot）；重启后恢复为同样 5 个 tab（2–6），
  激活 3。截图 `/tmp/bface-dsml-args-after-install.png`：DeepSeek 对话和末条 DSML 仍在，
  面板 `未监听`（重启清掉了内存监听态）。等待用户再次开始监听/注入即可用新解析器继续。
- 重启后工作页 `云解析DNS控制台` 仍有“添加记录”按钮，但对话框已关闭（`dialogs:[]`）；
  旧 `e:button-236` 不应复用，重来时应重新 `get_tree`。没有代用户继续点。

## 10:57 — 重装后出现的工具 JSON 未被消费（m12622）

- 用户在装好 `273dc2c` 后说“这个也没执行啊”：tab3 里最新 assistant 文字是一段
  `已思考…` + 普通 json 代码块（`{"tool":"js","args":{...}}`），界面 `监听中`、
  “等待你的下一条消息”、`已处理 1 步`。此前第 1 步 `evaluate` 已执行并回填。
- 把完整回复喂给 `parseListenableReply` 得到合法的 `evaluate` 工具调用；不是解析器漏了
  json/DSML。步骤停在 1、状态却被置成“等待你的下一条消息”，只能是 `handleReply` 曾把
  这条回复（或流的中间态）判成 `chat`。
- `ensureLoop` 当时先把 `next.id` 加入 `seen` 再 `handleReply`：如果 DOM 一度给出
  streaming=false 的半截文本（只有“已思考…”说明），它会被永久当作普通聊天，之后同一
  节点补齐出的 JSON 再也不会看。该竞态未能在 100ms 采样的普通回答上复现（那次按钮的
  generating selector 从流式到完成没有假 false）；证据是状态+步数的组合路径。
- 修复：新增 `s.chatAcks`（id → 当时文本）。普通聊天确认后不再把该 id 永久加入 `seen`，
  而是 let `chatAcks` 记住当时文本；同一 id 的文本变化后重新解析。非 chat 结果（tool/
  final/invalid）才加入 seen。`captureBaseline`/`resetConversationState` 清空。
  新单测 A-43：先给“我先读一下页面。”，再给同一 id 补 json 代码块，应执行 read_page；
  在 `git show HEAD:src/main/ai_agent.js` 上该测试超时失败（PRE_FIX_EXIT=1），补丁后通过。
- `npm test`：162 files / 2746 passed（`/tmp/bface-chat-reparse-tests.log`，EXIT 0）。
  还需 commit / 构建安装 / 实机验证并清理测试 tab7。
- 11:11 提交 `b49dde9 fix(web-ai): 监听回复文本补齐后重新判定工具 JSON`。
- 11:12 构建 `dist/BFace-3.5.2-arm64.dmg` 143.5 MB，verify（136 src 文件逐字节一致）通过；
  `install_app.cjs --force` 安装并重启。重启后监听状态重置。
- 恢复 5 个用户页签时，第一次恢复脚本在页面尚 loading（url 还是空串）时误把 2–6 全关了；立即用存档重新创建，
  现 tabs 为 8 ChatGPT、9 DeepSeek(active)、10 阿里云首页、11 云解析DNS、12 GitHub Copilot，5 页均 ready、标题 URL 正确；
  临时测试 tab7 已关闭。post-install 查 tab9：host 存在（x1043,y0,w171.7,h60），历史内容完整，`未监听`。
- 未实机复现「半截文本 streaming=false」竞态（单测 A-43 可人工构造并通过）；重启后需要用户重新点开始监听+注入。
