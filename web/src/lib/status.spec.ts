import { describe, expect, it } from "vitest";

import { statusText } from "@/lib/status";

describe("statusText", () => {
  it("已知状态给中文与颜色", () => {
    expect(statusText("delivery", "failed")).toEqual({ label: "失败", tone: "danger" });
    expect(statusText("audit", "rejected").label).toBe("被拒绝");
  });

  it("没见过的状态原样显示", () => {
    expect(statusText("activity", "archived")).toEqual({
      label: "archived",
      tone: "muted",
    });
  });
});
