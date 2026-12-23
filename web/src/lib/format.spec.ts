import { describe, expect, it } from "vitest";

import {
  formatAgo,
  formatBytes,
  formatCadence,
  formatDateTime,
  formatDay,
  formatUptime,
  formatWhen,
  orDash,
} from "@/lib/format";

describe("展示层格式化", () => {
  it("formatDateTime：ISO / 毫秒数 / 数字字符串同一个结果，按本地时间", () => {
    const local = new Date(2026, 9, 3, 4, 5, 6);
    const expected = "2026-10-03 04:05:06";

    expect(formatDateTime(local.toISOString())).toBe(expected);
    expect(formatDateTime(local.getTime())).toBe(expected);
    expect(formatDateTime(String(local.getTime()))).toBe(expected);
  });

  it("缺省给「—」，解析不出来时原样显示（不出 Invalid Date）", () => {
    expect(formatDateTime(undefined)).toBe("—");
    expect(formatDateTime("不是时间")).toBe("不是时间");
    expect(orDash("  ")).toBe("—");
    expect(orDash(undefined)).toBe("—");
    expect(orDash(" 刷屏 ")).toBe("刷屏");
  });

  it("正文里的时间：近的说今天、昨天、明天，远的给日期", () => {
    const at = (days: number): string => {
      const date = new Date();
      date.setDate(date.getDate() + days);
      date.setHours(15, 30, 0, 0);
      return date.toISOString();
    };
    expect(formatWhen(at(0))).toBe("今天 15:30");
    expect(formatWhen(at(-1))).toBe("昨天 15:30");
    expect(formatWhen(at(1))).toBe("明天 15:30");
    expect(formatWhen(at(5))).toBe(`${formatDay(at(5))} 15:30`);
    expect(formatWhen(undefined)).toBe("—");
    expect(formatWhen("不是时间")).toBe("不是时间");
  });

  it("时长 / 字节 / 任务节拍", () => {
    expect(formatUptime(30_000)).toBe("0 分钟");
    expect(formatUptime(93_784_000)).toBe("1 天 2 小时 3 分钟");
    expect(formatBytes(128 * 1024 * 1024)).toBe("128.0 MB");
    expect(formatBytes(1280 * 1024 * 1024)).toBe("1.25 GB");
    expect(formatCadence(0, 60_000)).toBe("每轮（60 秒）");
    expect(formatCadence(7_200_000, 60_000)).toBe("2 小时");
    expect(formatCadence(300_000, 60_000)).toBe("5 分钟");
    expect(formatCadence(1_500, 60_000)).toBe("2 秒");
  });

  it("多久以前：一个月以外给日期", () => {
    const now = new Date(2026, 9, 3, 12, 0, 0).getTime();
    const ago = (ms: number): string => formatAgo(new Date(now - ms).toISOString(), now);

    expect(ago(20_000)).toBe("刚刚");
    expect(ago(5 * 60_000)).toBe("5 分钟前");
    expect(ago(3 * 3_600_000)).toBe("3 小时前");
    expect(ago(2 * 86_400_000)).toBe("2 天前");
    expect(ago(40 * 86_400_000)).toBe("2026-08-24");
    expect(formatAgo("不是时间", now)).toBe("不是时间");
  });
});
