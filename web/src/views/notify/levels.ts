/** 门槛数值的人话（与机器人 `/notify level` 的展示一致）。 */
export function levelLabel(level: number): string {
  if (level <= 0) {
    return "不限";
  }
  const groupAxis: Record<number, string> = {
    110: "群成员",
    120: "审核员",
    130: "群管理员",
    140: "本群超管",
  };
  const named = groupAxis[level];
  if (named !== undefined) {
    return `${level}（${named}）`;
  }
  if (level >= 210 && level <= 240) {
    return `${level}（平台档）`;
  }
  return String(level);
}
