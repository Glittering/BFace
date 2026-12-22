# v3.5.2 全平台测试、打包与发布

## 目标

1. 对当前 `main`（`69fb5b0`）做全面测试：全量单测 + 全量 e2e。
2. 通过后跑正式发版：全平台打包（darwin-arm64、darwin-x64、win32-x64、linux-x64）→ GitHub Release 资产 → npm → MCP registry → 本机安装 → 已安装产物验收。
3. 核对远端结果，记录证据并恢复本机用户页签。

## 步骤

1. 记录当前状态（提交、远点、认证、已开页签）。
2. `npm test`、`npm run e2e:all`；任何失败先修再重跑。
3. 写发版说明；确保 release 前置检查干净（仅保留本地排除的草稿文件）。
4. `node scripts/release.cjs patch --full-test --platforms=... --notes=...`（如果中途失败，按脚本的 `--resume` 续跑）。
5. 核对 GitHub Release 资产 / npm / MCP registry；核对已安装 App 版本；恢复用户页签。
6. 提交记录文档并最终报告。
