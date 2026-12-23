import { displayClock } from "../../kernel/timeFormat.js";
import type { GroupConfig } from "./groupConfigCore.js";

/**
 * 按时段换规则：到了时段就用时段里写的值，出了时段自动用回平时的值。
 *
 * 只影响「现在用哪套值」，从不改写保存的规则：停机、崩溃都不会卡在夜间那一套。
 */

/** 能按时段换的字段。关键词、名单和文案不换，免得同一个词时灵时不灵说不清。 */
export const SCHEDULE_FIELDS = [
  "wordFilterEnabled",
  "punishActions",
  "muteDurationSeconds",
  "floodEnabled",
  "floodMaxMessages",
  "floodWindowSeconds",
  "floodMaxRepeats",
  "floodActions",
  "blockLinks",
  "blockGroupNumbers",
  "blockCards",
  "adNewcomerDays",
  "adActions",
  "escalationEnabled",
  "joinDecision",
] as const satisfies readonly (keyof GroupConfig)[];

export type ScheduleField = (typeof SCHEDULE_FIELDS)[number];
export type ScheduledRules = Pick<GroupConfig, ScheduleField>;

export interface RuleSchedule {
  /** `HH:MM`，展示时区。和 `end` 相同表示从这一刻起 24 小时。 */
  readonly start: string;
  /** 不含这一分钟；比 `start` 早表示到第二天。 */
  readonly end: string;
  /** 星期几开始（0 = 周日）；空 = 每天。 */
  readonly days: readonly number[];
  readonly set: ScheduledRules;
}

export const SCHEDULE_MAX_COUNT = 6;

const DAY_MINUTES = 24 * 60;
const WEEK_MINUTES = 7 * DAY_MINUTES;
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

export function isScheduleField(field: string): field is ScheduleField {
  return (SCHEDULE_FIELDS as readonly string[]).includes(field);
}

export function isClockTime(value: unknown): value is string {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value);
}

export function minuteOfDay(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

/** 一周里的哪些分钟：`[起点, 长度]`，起点从周日零点算。 */
function weekSpans({ start, end, days }: RuleSchedule): Array<[number, number]> {
  const from = minuteOfDay(start);
  const length = (minuteOfDay(end) - from + DAY_MINUTES) % DAY_MINUTES || DAY_MINUTES;
  return (days.length > 0 ? days : EVERY_DAY).map((day) => [
    day * DAY_MINUTES + from,
    length,
  ]);
}

/** `later` 比 `earlier` 晚多少分钟，按一周循环。 */
const minutesAfter = (later: number, earlier: number): number =>
  (later - earlier + WEEK_MINUTES) % WEEK_MINUTES;

/** 某一刻落在哪个时段里。 */
export function scheduleAt(
  schedules: readonly RuleSchedule[],
  at: Date,
): RuleSchedule | undefined {
  if (schedules.length === 0) {
    return undefined;
  }
  const { weekday, hour, minute } = displayClock(at);
  const now = weekday * DAY_MINUTES + hour * 60 + minute;
  return schedules.find((schedule) =>
    weekSpans(schedule).some(([from, length]) => minutesAfter(now, from) < length),
  );
}

export function schedulesOverlap(a: RuleSchedule, b: RuleSchedule): boolean {
  return weekSpans(a).some(([fromA, lengthA]) =>
    weekSpans(b).some(
      ([fromB, lengthB]) =>
        minutesAfter(fromB, fromA) < lengthA || minutesAfter(fromA, fromB) < lengthB,
    ),
  );
}

/** `每天 23:00 到次日 07:00`、`周六、周日全天`。 */
export function describeScheduleTime({ start, end, days }: RuleSchedule): string {
  const when =
    days.length === 0 || days.length === 7
      ? "每天"
      : days.map((day) => WEEKDAYS[day]).join("、");
  if (start === "00:00" && end === "00:00") {
    return `${when}全天`;
  }
  const next = minuteOfDay(end) <= minuteOfDay(start) ? "次日 " : "";
  return `${when} ${start} 到${next || " "}${end}`;
}
