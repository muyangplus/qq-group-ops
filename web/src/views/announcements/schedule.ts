/** 定时发言的时间：常见的几种点选，其余的才写 cron。存的始终是 5 段 cron。 */

export type ScheduleKind = "daily" | "weekly" | "monthly" | "custom";

export interface Schedule {
  kind: ScheduleKind;
  /** `HH:mm`；`custom` 时不用。 */
  time: string;
  /** 1–7 = 周一到周日；只有 `weekly` 用。 */
  weekdays: number[];
  /** 每月几号；只有 `monthly` 用。 */
  day: number;
}

const WEEKDAY_NAMES = ["一", "二", "三", "四", "五", "六", "日"];
export const WEEKDAYS = WEEKDAY_NAMES.map((name, index) => ({ value: index + 1, label: name }));

const EMPTY: Schedule = { kind: "daily", time: "", weekdays: [1, 2, 3, 4, 5], day: 1 };

/** 认得出来的写法变成点选项，认不出来的归到 `custom`；空的当作还没填的「每天」。 */
export function parseSchedule(cron: string): Schedule {
  const text = cron.trim();
  if (text === "") {
    return { ...EMPTY };
  }
  const custom: Schedule = { ...EMPTY, kind: "custom" };
  const fields = text.split(/\s+/u);
  const [minute = "", hour = "", day = "", month = "", week = ""] = fields;
  if (
    fields.length !== 5 ||
    month !== "*" ||
    !inRange(minute, 0, 59) ||
    !inRange(hour, 0, 23)
  ) {
    return custom;
  }
  const time = `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
  if (day === "*" && week === "*") {
    return { ...EMPTY, time };
  }
  if (week === "*" && inRange(day, 1, 31)) {
    return { ...EMPTY, kind: "monthly", time, day: Number(day) };
  }
  const weekdays = day === "*" ? parseWeekdays(week) : undefined;
  return weekdays ? { ...EMPTY, kind: "weekly", time, weekdays } : custom;
}

/** 点选的结果写成 cron；还没填完返回空串。`custom` 由输入框自己给，不走这里。 */
export function scheduleToCron({ kind, time, weekdays, day }: Schedule): string {
  const match = /^(\d{2}):(\d{2})$/u.exec(time);
  if (!match || (kind === "weekly" && weekdays.length === 0)) {
    return "";
  }
  const clock = `${Number(match[2])} ${Number(match[1])}`;
  switch (kind) {
    case "weekly":
      return `${clock} * * ${[...weekdays].sort((a, b) => a - b).join(",")}`;
    case "monthly":
      return `${clock} ${day} * *`;
    default:
      return `${clock} * * *`;
  }
}

/** 列表里给人看的写法；认不出来的返回空串，照旧显示 cron。 */
export function scheduleText(cron: string): string {
  const { kind, time, weekdays, day } = parseSchedule(cron);
  if (kind === "custom" || time === "") {
    return "";
  }
  if (kind === "monthly") {
    return `每月 ${day} 号 ${time}`;
  }
  if (kind === "daily" || weekdays.length === 7) {
    return `每天 ${time}`;
  }
  const picked = weekdays.join(",");
  if (picked === "1,2,3,4,5") {
    return `周一到周五 ${time}`;
  }
  return `每周${weekdays.map((value) => WEEKDAY_NAMES[value - 1]).join("、")} ${time}`;
}

function inRange(text: string, min: number, max: number): boolean {
  return /^\d{1,2}$/u.test(text) && Number(text) >= min && Number(text) <= max;
}

/** `1-5`、`1,3,5`、`6,0`；带步长的不认。0 和 7 都是周日。 */
function parseWeekdays(text: string): number[] | undefined {
  const days = new Set<number>();
  for (const part of text.split(",")) {
    const match = /^([0-7])(?:-([0-7]))?$/u.exec(part);
    if (!match) {
      return undefined;
    }
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (end < start) {
      return undefined;
    }
    for (let value = start; value <= end; value += 1) {
      days.add(value === 0 ? 7 : value);
    }
  }
  return [...days].sort((a, b) => a - b);
}
