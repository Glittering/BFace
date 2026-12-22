# Web AI 入口可见性与操作页错误 — 2026-12-22

## 用户反馈

1. 豆包操作页显示成「千问-阿里 AI 助手」；ChatGPT 显示成 Google 搜索。
2. ChatGPT 的 BFace 标签贴最左侧，没有任何间距；可以靠左留距或移到右侧。
3. 千问和 ChatGPT 的新聊天没有 BFace 标签。

## 目标

- 修复千问 `/chat` 新聊天页的 provider 识别，恢复页内 BFace 控件。
- 修复 ChatGPT 新聊天被挂到 0×0 旧 header 的问题，标签重新出现在可见 header。
- ChatGPT 登录态 header 的标签左侧留 12px。
- 说明操作页选择逻辑：同组最近活动非 AI 页优先；千问 URL 漏识别是豆包看错的根因。
- 全套测试、提交、构建、安装、在真实页面验证。

## 已确认的根因

- `src/shared/ai_providers.cjs` 的 Qwen `chatPathPattern` 只允许 `/chat/<id>`，真实新聊天是 `/chat`（无 id）。URL 识别失败 → 该页被当作普通可操作页，并且 qwen 不挂标签。
- ChatGPT 登录态新聊天页有两个 `<header>`：旧 header 0×0、新 header 1264×52；`findHeaderAnchor` 只取第一个命中，得到 0×0 旧 header。`apply()` 只在 `isConnected === false` 时重挂，所以 host 一直留在隐藏 header。
- 操作页由 `resolveTargetTab` 在同组内按 `recentActiveTabs` 选择可操作页（排除 AI 聊天页）。ChatGPT 在用户当时最近活动的非 AI 页是 Google 搜索，所以显示 Google；这不是选错目标，只是规则如此。

## 下一步

- 已改代码 + 单测（待全套确认）→ 记录 → 提交 → 构建 DMG → verify → install → 真实页面截图验证 → 清理。
