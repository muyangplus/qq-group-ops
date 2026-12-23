import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import EscalationSteps from "@/views/rules/EscalationSteps.vue";
import {
  describeJoinPolicy,
  describeRuleText,
  isRuleVisible,
  ruleField,
  ruleValueToText,
} from "@/views/rules/ruleFields";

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

  it("名单对不上只转人工，不写成会自动拒绝", () => {
    const listed = { joinRequireListed: "on" };
    expect(policy({ joinDecision: "auto_approve", ...listed })).toBe(
      "和本群名单对得上的自动通过；其余转人工。",
    );
    expect(policy({ joinDecision: "approve_on_match", joinRequireClass: "on", ...listed })).toBe(
      "回答里写了班级，并且和本群名单对得上，就自动通过；其余转人工。",
    );
    expect(policy({ joinDecision: "reject_on_mismatch", ...listed })).toContain("都会转人工");
    expect(policy({ joinDecision: "reject_on_mismatch", joinRequireClass: "on", ...listed })).toBe(
      "没做到「写了班级」就自动拒绝；做到了的，以及拿不准的转人工。",
    );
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

describe("屡犯加重", () => {
  const def = ruleField("escalationSteps")!;

  it("数组和控件文本互转，确认框里写成人话", () => {
    const text = ruleValueToText(def, ["warn", "600", "kick"]);
    expect(text).toBe("warn,600,kick");
    expect(describeRuleText(def, text)).toBe("第 1 次只警告，第 2 次禁言 10 分钟，第 3 次移出群");
  });

  it("加一次、改处理、删掉", async () => {
    const wrapper = mount(EscalationSteps, {
      props: { id: "steps", disabled: false, modelValue: "warn,600" },
    });
    const last = (): unknown => wrapper.emitted("update:modelValue")?.at(-1)?.[0];
    await wrapper.findAll("button").at(-1)!.trigger("click");
    expect(last()).toBe("warn,600,86400");
    await wrapper.findAll("select")[0]!.setValue("kick");
    expect(last()).toBe("kick,600,86400");
    await wrapper.get('[aria-label="删掉第 2 次"]').trigger("click");
    expect(last()).toBe("kick,86400");
    await wrapper.get("#steps-1").setValue("");
    expect(last()).toBe("kick,0");
  });
});

it("刷屏、广告、加重的细项在开关打开后才显示", () => {
  expect(isRuleVisible("floodMaxMessages", read({}))).toBe(false);
  expect(isRuleVisible("floodMaxMessages", read({ floodEnabled: "on" }))).toBe(true);
  expect(isRuleVisible("allowedHosts", read({ blockCards: "on" }))).toBe(true);
});
