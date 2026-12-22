# ChatGPT 新聊天 BFace 面板被输入框遮挡（未复现）

用户报告（23:24）：在 ChatGPT 新标签/新聊天里点 BFace 双面标签，弹出面板会被 ChatGPT 输入框遮住，怀疑浮层层级太低。

## 已做的实机检查

- 普通会话 tab2：点 host 后等待一帧，panel 正常盖在正文上；elementsFromPoint 第一项是 host。
- 新建 tab8 ChatGPT `/`，进入 ChatGPT 自己的「新聊天」（SPA）：
  - host 在 visible header 内 rect [272,10,171.7,32]，host computed z-index 60、position relative；父 header fixed z-index 30。
  - 空新聊天、输入 270 字/900 字多行草稿（composer 涨到 y=68..614）、窗口缩小到 1280×640（composer 26 高 y=256，与 panel 重叠）三种情况。
  - 各情况点击 host 后 `document.elementsFromPoint(500,262)` 第一项始终是 `#__bface_agent_ui__`，截图均显示 panel 在输入框之上（不是在下面）。
- 用来比较的截图：`/tmp/bface-chatgpt-newchat-overlap.png`、`/tmp/bface-chatgpt-newchat-longdraft2.png`、`/tmp/bface-chatgpt-spa-newchat-panel.png`、`/tmp/bface-chatgpt-shortwindow-overlap.png`。
- 清理：窗口恢复 1280×800；关闭测试 tab8；active 回 tab2（原 ChatGPT 会话）；panel 已关；临时 data-ai-id 已移除。

## 结论

当前构建（commit 751d9d0 安装后）在以上新聊天状态中无法复现遮挡；DOM stack 与截图证据指向 host 位于 ChatGPT 输入框之上。没有改源码。要定位用户看到的状态，需要用户给一张截图/复现步骤（具体窗口大小、是否刚打开“新聊天”、是否旧构建未刷新）。
