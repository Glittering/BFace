// One source for the shell budget shared by the executor, Web AI parser and
// MCP transport timeout. Values are milliseconds unless the name says otherwise.
export const DEFAULT_SHELL_TIMEOUT_MS = 30000;
export const MAX_SHELL_TIMEOUT_MS = 300000;
export const MAX_SHELL_COMMAND_LENGTH = 20000;
export const MAX_SHELL_OUTPUT_BYTES = 32768;

// Web-AI 代理的 shell 回填预算。上下文窗口才是稀缺资源：一条结果最多只进
// 这么多字符（头重尾轻），完整输出落盘到临时文件，模型需要时用 sed 看。
export const SHELL_RESULT_MAX_CHARS = 4000;
export const SHELL_RESULT_HEAD_CHARS = 2800;
export const SHELL_RESULT_TAIL_CHARS = 800;
export const SHELL_RESULT_MAX_LINE_CHARS = 400;
// 会话 shell 的落盘上限：显示 4K 不代表执行器只能留 32K。
export const MAX_SHELL_SPOOL_BYTES = 4 * 1024 * 1024;
