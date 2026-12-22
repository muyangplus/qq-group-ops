const DURATION_UNITS = [
  { seconds: 24 * 60 * 60, label: "天" },
  { seconds: 60 * 60, label: "小时" },
  { seconds: 60, label: "分钟" },
] as const;

/** 秒 → 中文时长：用能整除的最大单位（仅用于展示）。 */
export function formatDuration(seconds: number): string {
  const value = Math.max(0, Math.floor(seconds));
  const unit = DURATION_UNITS.find(
    (item) => value >= item.seconds && value % item.seconds === 0,
  );
  return unit ? `${value / unit.seconds} ${unit.label}` : `${value} 秒`;
}
