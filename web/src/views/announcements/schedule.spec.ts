import { describe, expect, it } from "vitest";

import { parseSchedule, scheduleText, scheduleToCron } from "@/views/announcements/schedule";

describe("定时发言的时间", () => {
  it.each([
    ["0 9 * * *", "每天 09:00"],
    ["30 21 * * 1-5", "周一到周五 21:30"],
    ["5 8 * * 6,0", "每周六、日 08:05"],
    ["0 0 * * 0-6", "每天 00:00"],
    ["0 12 15 * *", "每月 15 号 12:00"],
  ])("%s 写成「%s」，点选后意思不变", (cron, text) => {
    expect(scheduleText(cron)).toBe(text);
    expect(scheduleText(scheduleToCron(parseSchedule(cron)))).toBe(text);
  });

  it.each([
    "*/10 * * * *",
    "0 9 1 * 1",
    "0 9 * 6 *",
    "0 8,20 * * *",
    "0 9 * * 1-5/2",
    "0 9 * * 5-1",
    "99 9 * * *",
    "0 9 * *",
  ])("%s 认不出来就留给自己写", (cron) => {
    expect(parseSchedule(cron).kind).toBe("custom");
    expect(scheduleText(cron)).toBe("");
  });

  it("没填时间或一天都没选：不给出半截的时间表", () => {
    const empty = parseSchedule("");
    expect(empty.kind).toBe("daily");
    expect(scheduleToCron(empty)).toBe("");
    expect(
      scheduleToCron({ kind: "weekly", time: "09:00", weekdays: [], day: 1 }),
    ).toBe("");
  });
});
