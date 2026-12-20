// One source for the shell budget shared by the executor, Web AI parser and
// MCP transport timeout. Values are milliseconds unless the name says otherwise.
export const DEFAULT_SHELL_TIMEOUT_MS = 30000;
export const MAX_SHELL_TIMEOUT_MS = 300000;
export const MAX_SHELL_COMMAND_LENGTH = 20000;
export const MAX_SHELL_OUTPUT_BYTES = 32768;
