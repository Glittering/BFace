# 进度

- 2026-12-25 00:44：收到用户“测试新版本，运行阿里云各个网页 + token plan 多页面压力测试”。
- 已确认现有 BFace pid 18005/9223 存活且未重启；新代码 HEAD 4954cac。
- 00:47：克隆 public 登录态（只读快照）并启动隔离新版 main 75803/WS 9371/inspector 9372；阶段 1 完成。
- 00:48–00:51：真实页矩阵/登录态探测；public token-plan 和平台页可登录，aliyun-tx8 cookie 过期跳登录；
  基线音频 active-only 验证通过；阶段 2 完成。
- 00:54:41：启动 `aliyun_stress.cjs`（12 tabs / 7.3GB 达到 guard，跳过 3 页）；阶段 3/4 进行中。
  已发现 token-plan/平台页响应式追加 aplus `<script>`（不是 BFace 对象泄漏），根因是本地 DNS
  把 aplus.qianwenai.com 解析为 0.0.0.0；见 findings.md。
- 00:57：首轮压力测试结束；关闭登录失败 tab 和 token 副本后应用层 per-tab 结构无残留；
  音频 active-only 验证通过。阶段 3/4 证据完成。
- 01:04–01:06：复查发现 `network_configure(enabled:false)` 未真正关闭 CDP Network 域，迟到
  CDP 事件也仍会记账；按生命周期补全关闭/重试/竞态/销毁处理并新增 PM-NET-6..10 测试。
  单元/模块/真实 Electron e2e 验证通过；提交后重启隔离实例（仍不动用户 18005）复测新版。
