/** 日期时间控件给的是 `2026-10-01T19:30`，后端认 `2026-10-01 19:30`；其它内容只去掉首尾空格。 */
export function fieldInputToText(value: string): string {
  return value.trim().replace(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/u, "$1 $2");
}
