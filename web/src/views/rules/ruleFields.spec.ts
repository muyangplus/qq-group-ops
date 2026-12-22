import { describe, expect, it } from "vitest";

import { describeJoinPolicy, isRuleVisible } from "@/views/rules/ruleFields";

const read =
  (values: Record<string, string>) =>
  (field: string): string =>
    ({ enabled: "on", joinAuditEnabled: "on", ...values })[field] ?? "";

describe("入群审批现在的效果", () => {
  const policy = (values: Record<string, string>): string => describeJoinPolicy(read(values));

  it("关了审核或没启用机器人，别的选项都不管用", () => {
    expect(policy({ joinDecision: "auto_approve", joinAuditEnabled: "off" })).toContain("人工审批");
    expect(policy({ joinDecision: "auto_approve", enabled: "off" })).toContain("没有启用机器人");
  });

  it("旧开关会盖过「全部人工审批」", () => {
    expect(policy({ joinDecision: "manual" })).toBe("所有申请都等人工审批。");
    expect(policy({ joinDecision: "manual", autoApproveJoin: "on" })).toBe("所有申请都会自动通过。");
  });

  it("把勾了的要求列出来；一项都没勾时说清会全转人工", () => {
    expect(
      policy({ joinDecision: "approve_on_match", joinRequireClass: "on", joinRequireName: "on" }),
    ).toBe("回答里写了班级、写了姓名，就自动通过；其余转人工。");
    expect(policy({ joinDecision: "approve_on_match" })).toContain("还没有设任何要求");
  });

  it("学院年级名单是硬条件，自动通过也会先看它", () => {
    expect(policy({ joinDecision: "auto_approve", denyYears: "21" })).toContain("自动拒绝");
  });

  it("读不到生效值就不下结论", () => {
    expect(policy({})).toBe("");
  });
});

it("旧开关只在它起作用时显示", () => {
  expect(isRuleVisible("autoApproveJoin", read({ joinDecision: "manual" }))).toBe(true);
  expect(isRuleVisible("autoApproveJoin", read({ joinDecision: "auto_approve" }))).toBe(false);
  expect(isRuleVisible("joinRequireClass", read({ joinDecision: "auto_approve" }))).toBe(true);
});
