# Progress

- 23:38 — 用户报告 BFace 不在「默认浏览器」选项里。查 Info.plist（无 CFBundleURLTypes）、对比 Tabbit/豆包、用 NSWorkspace 列表确认 BFace 不在候选中。
- 23:40 — 设计并实现：plist URL types + `open-url`/argv → external URL queue → `pageManager.newTab`。build_dmg 注入 plist，verify_build 硬校验；新增测试。
- 23:42 — 单测 4 passed，`npm test` 161 files / 2732 passed。下一步：commit → build → install → NSWorkspace 与真实链接打开验证。
