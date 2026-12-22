# Findings

- 用户看的是 BFace 页内面板（`src/preload/ai_agent_ui.cjs`）。原来 target-row 有标题 `操作页` 和蓝色 `换一个`，两个 toggle 文案是 `本机命令：…` / `电脑操作：…`。
- 2026-12-22 已让 `list_tabs()` 列出同组其它 AI 聊天页，并允许 agent 用 `switch_tab` 切换、`open_url` 打开新页；`操作页` 不再是唯一选页入口，也不再是权限边界。它仍有价值作为“初始工作页”提示（尤其用户刚点开监听时），因此保留成只读的 `当前操作页`，去掉 `换一个`。
- `state.target` 仍被 `targetCandidates`、`resolveTargetTab`、`open_url`、`switch_tab` 等使用；不能删概念，只删手工轮换入口。`nextTarget` 只有 UI 的 `next_target` 一个入口，删除干净。
- 开关改名按用户原话：`本机命令`→`操作双面`（实际授权是 shell），`电脑操作`→`操作电脑`（computer-use）。prompt 中的开关名称、tooltip、README 同步改，以免模型看到的名称和面板不一致。
