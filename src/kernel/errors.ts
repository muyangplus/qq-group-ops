/** 把未知异常变成一行可读文字（日志与用户回执共用）。 */
export function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
