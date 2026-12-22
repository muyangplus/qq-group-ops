import { displayDayStart, displayClock } from "../../kernel/timeFormat.js";
import type { DigestRange } from "./digestCounts.js";

export type DigestPeriod = "daily" | "weekly";

/** 过了发送时间这么久还没发就算了：机器人下午才启动时，不补早上的小结。 */
const SEND_WINDOW_HOURS = 3;
const MONDAY = 1;

export interface DueDigest {
  period: DigestPeriod;
  range: DigestRange;
  /** 去重 id，带统计时段的最后一天，例如 `digest:daily:2026-12-21`。 */
  dedupeId: string;
}

/**
 * 现在该发哪些小结（按展示时区算日期和钟点）。
 *
 * 每日小结统计昨天；每周小结只在周一发，统计上周一到上周日。
 */
export function dueDigests(now: Date, hour: number): DueDigest[] {
  const clock = displayClock(now);
  if (clock.hour < hour || clock.hour >= hour + SEND_WINDOW_HOURS) {
    return [];
  }
  const today = displayDayStart(now);
  const due = (period: DigestPeriod, days: number): DueDigest => ({
    period,
    range: { from: displayDayStart(now, -days), to: today },
    dedupeId: `digest:${period}:${displayClock(displayDayStart(now, -1)).date}`,
  });
  return clock.weekday === MONDAY
    ? [due("daily", 1), due("weekly", 7)]
    : [due("daily", 1)];
}
