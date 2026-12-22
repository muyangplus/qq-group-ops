import { describe, expect, it } from "vitest";

import { durationText, durationUnit, readableActions } from "@/lib/duration";

describe("时长的写法", () => {
  it("秒说成最顺口的单位，除不尽就分段写", () => {
    expect(durationText(600)).toBe("10 分钟");
    expect(durationText(86_400)).toBe("1 天");
    expect(durationText(5_400)).toBe("1 小时 30 分钟");
    expect(durationText(45)).toBe("45 秒");
    expect(durationText(0)).toBe("0 秒");
  });

  it("挑能整除的最大单位，来回换算不丢精度", () => {
    expect([600, 3_600, 90, 604_800, 0].map(durationUnit)).toEqual([60, 3_600, 1, 86_400, 60]);
  });

  it("只改禁言的秒数，其余原样", () => {
    expect(readableActions("撤回消息 + 禁言 600 秒")).toBe("撤回消息 + 禁言 10 分钟");
    expect(readableActions("仅警告")).toBe("仅警告");
  });
});
