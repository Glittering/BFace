# 任务：让 BFace 成为系统可选的默认浏览器

1. 查清系统不显示 BFace 的根因（Info.plist URL scheme 声明）。
2. 补 plist 声明，并让系统交来的 URL 真能在 BFace 打开（open-url / second-instance argv）。
3. 构建、verify、单测与全量测试。
4. 安装后核对：NSWorkspace 候选、系统设置列表、真实链接打开。
5. 记录、提交、安装、清理测试 tab。
