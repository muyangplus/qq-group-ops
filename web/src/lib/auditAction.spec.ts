import { describe, expect, it } from "vitest";

import { AUDIT_ACTION_OPTIONS, auditActionText } from "@/lib/auditAction";

describe("auditAction", () => {
  it("机器人里和后台做的同一件事，名字一样，筛选里分得开", () => {
    expect(auditActionText("approve_join_request")).toBe("通过入群申请");
    expect(auditActionText("admin_api:approve_join")).toBe("通过入群申请");
    const labels = AUDIT_ACTION_OPTIONS[0]!.options.map((option) => option.label);
    expect(labels).toContain("通过入群申请");
    expect(labels).toContain("通过入群申请（后台）");
  });

  it("没收录的动作原样显示", () => {
    expect(auditActionText("some_new_action")).toBe("some_new_action");
  });
});
