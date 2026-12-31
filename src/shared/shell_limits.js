// One source for the shell budget shared by the executor, Web AI parser and
// MCP transport timeout. Values are milliseconds unless the name says otherwise.
export const DEFAULT_SHELL_TIMEOUT_MS = 30000;
export const MAX_SHELL_TIMEOUT_MS = 300000;
export const MAX_SHELL_COMMAND_LENGTH = 20000;
export const MAX_SHELL_OUTPUT_BYTES = 32768;

// Web-AI 代理的 shell 回填预算。上下文窗口才是稀缺资源：一条结果最多只进
// 这么多字符（fail-closed：超预算不返回正文，只报总行数/字符数）；完整输出
// 落盘只作内部兜底，不把临时路径暴露给模型，逼模型拆小查询或加过滤重查。
export const SHELL_RESULT_MAX_CHARS = 4000;
export const SHELL_RESULT_MAX_LINE_CHARS = 400;
// 会话 shell 的落盘上限：显示 4K 不代表执行器只能留 32K。
export const MAX_SHELL_SPOOL_BYTES = 4 * 1024 * 1024;
