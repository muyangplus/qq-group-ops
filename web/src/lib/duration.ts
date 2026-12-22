/** 时长的写法：接口一律用秒，页面上说成「10 分钟」「1 天」。 */

/** 从大到小；`seconds` 是换算倍数。 */
export const DURATION_UNITS = [
  { label: "天", seconds: 86_400 },
  { label: "小时", seconds: 3_600 },
  { label: "分钟", seconds: 60 },
  { label: "秒", seconds: 1 },
] as const;

/** 能整除的最大单位；0 按分钟算。 */
export function durationUnit(seconds: number): number {
  return seconds === 0
    ? 60
    : (DURATION_UNITS.find((unit) => seconds % unit.seconds === 0)?.seconds ?? 1);
}

/** 秒 → `10 分钟`；除不尽的分段写：`1 小时 30 分钟`。 */
export function durationText(seconds: number): string {
  let rest = seconds;
  const parts: string[] = [];
  for (const unit of DURATION_UNITS) {
    const count = Math.floor(rest / unit.seconds);
    if (count > 0) {
      parts.push(`${count} ${unit.label}`);
      rest -= count * unit.seconds;
    }
  }
  return parts.join(" ") || "0 秒";
}

/** 后端给的动作摘要（`撤回消息 + 禁言 600 秒`）里的秒数换成好读的写法。 */
export function readableActions(text: string): string {
  return text.replace(/禁言 (\d+) 秒/gu, (_, seconds: string) => `禁言 ${durationText(Number(seconds))}`);
}
