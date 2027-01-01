import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session";
import { stubFetch } from "@/test/fetch";
import RulesView from "@/views/RulesView.vue";

/**
 * 规则页的收尾批次 E：
 * - 覆盖率总览（平台超管 240，只读）：哪些群覆盖了哪些字段；
 * - 一次改多项：在表单里改 → 确认框里逐项 diff → **一次 PUT**（服务端先全校验再落库）。
 */
function signIn(platformLevel: number): void {
  setActivePinia(createPinia());
  const session = useSessionStore();
  session.identity = {
    userId: platformLevel >= 240 ? "boss" : "admin",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    permissions: {
      platformLevel,
      groups: [
        {
          groupId: "g1",
          level: 130,
          group: {
            kind: "group" as const,
            officialId: "g1",
            label: "50001",
          },
        },
      ],
    },
  };
}

const RULES = {
  groupId: "g1",
  group: { kind: "group" as const, officialId: "g1", label: "50001" },
  override: { warningMessage: "旧文案" },
  settings: [],
  effective: { warningMessage: "旧文案", muteDurationSeconds: 300, keywords: [] },
};

const OVERRIDES = {
  items: [
    {
      groupId: "g1",
      group: { kind: "group" as const, officialId: "g1", label: "50001" },
      fields: ["warningMessage", "keywords"],
      labels: ["警告语", "关键词"],
      fieldCount: 2,
    },
  ],
  totalGroups: 1,
  totalFields: 2,
};

function stubRules(): ReturnType<typeof stubFetch> {
  return stubFetch((call) => {
    if (call.path.startsWith("/api/rules/overrides")) {
      return { body: OVERRIDES };
    }
    if (call.method === "PUT") {
      return {
        body: {
          groupId: "g1",
          locale: "group",
          fields: ["warningMessage", "muteDurationSeconds"],
          changes: [
            {
              field: "warningMessage",
              label: "警告语",
              before: "旧文案",
              after: "新文案",
            },
            {
              field: "muteDurationSeconds",
              label: "禁言时长",
              before: "300",
              after: "600",
            },
          ],
          message: "已更新群规则。",
        },
      };
    }
    return { body: RULES };
  });
}

async function click(wrapper: VueWrapper, label: string): Promise<void> {
  await wrapper
    .findAll("button")
    .find((button) => button.text() === label)!
    .trigger("click");
  await flushPromises();
}

describe("RulesView", () => {
  it("覆盖率总览：列出有覆盖的群与字段（全局超管）", async () => {
    signIn(240);
    const fetch = stubRules();

    const wrapper = mount(RulesView);
    await flushPromises();

    expect(fetch.calls.map((call) => call.path)).toContain("/api/rules/overrides");
    expect(
      fetch.calls.filter((call) => call.path === "/api/rules/overrides"),
    ).toHaveLength(1);
    const table = wrapper.get("#rule-overrides");
    expect(table.text()).toContain("50001");
    expect(table.text()).toContain("警告语");
    expect(table.text()).toContain("关键词");
    expect(wrapper.text()).toContain("共 1 个群 · 2 个字段");
    fetch.restore();
  });

  it("一次改多项：清单出 diff、确认后才发一次 PUT（带 updates）", async () => {
    signIn(240);
    const fetch = stubRules();

    const wrapper = mount(RulesView);
    await flushPromises();

    // 直接在表单里改两项；没动过之前没有保存条
    expect(wrapper.find("#rule-save-bar").exists()).toBe(false);
    await wrapper.get("#rule-warningMessage").setValue("新文案");
    // 时长按最顺口的单位显示（300 秒 = 5 分钟），提交时换回秒
    const mute = wrapper.get("#rule-muteDurationSeconds");
    expect((mute.element as HTMLInputElement).value).toBe("5");
    await mute.setValue("10");

    const bar = wrapper.get("#rule-save-bar");
    expect(bar.text()).toContain("已修改 2 项");
    // 还没提交：没有 PUT
    expect(fetch.calls.some((call) => call.method === "PUT")).toBe(false);

    await click(wrapper, "检查并保存");
    // 确认框里逐项列「旧值 → 新值」（旧值取当前生效值），这时仍然没有 PUT
    const diff = wrapper.get("#rule-diff");
    expect(diff.findAll("dt")).toHaveLength(2);
    expect(diff.text()).toContain("旧文案");
    expect(diff.text()).toContain("新文案");
    expect(diff.text()).toContain("5 分钟 → 10 分钟");
    expect(fetch.calls.some((call) => call.method === "PUT")).toBe(false);
    await click(wrapper, "确认保存");

    expect(fetch.calls.filter((call) => call.method === "PUT")).toHaveLength(1);
    const put = fetch.calls.find((call) => call.method === "PUT");
    expect(put?.path).toBe("/api/rules");
    expect(put?.csrf).toBe(true);
    expect(put?.body).toEqual({
      group: "g1",
      updates: [
        { field: "muteDurationSeconds", value: "600" },
        { field: "warningMessage", value: "新文案" },
      ],
    });
    // 回执用服务端算的 diff；草稿清空
    expect(wrapper.text()).toContain("已更新群规则");
    expect(wrapper.text()).toContain("警告语：旧文案 → 新文案");
    expect(wrapper.find("#rule-save-bar").exists()).toBe(false);
    fetch.restore();
  });

  it("改回原值不算改动；放弃后回到原值", async () => {
    signIn(130);
    const fetch = stubRules();
    const wrapper = mount(RulesView);
    await flushPromises();
    const field = wrapper.get("#rule-warningMessage");

    await field.setValue("新文案");
    await field.setValue("旧文案");
    expect(wrapper.find("#rule-save-bar").exists()).toBe(false);

    await field.setValue("新文案");
    await click(wrapper, "放弃");
    expect((field.element as HTMLInputElement).value).toBe("旧文案");
    expect(wrapper.find("#rule-save-bar").exists()).toBe(false);
    expect(fetch.calls.some((call) => call.method === "PUT")).toBe(false);
    fetch.restore();
  });

  it("非超管：不发覆盖率总览请求，也没有那一段", async () => {
    signIn(130);
    const fetch = stubRules();

    const wrapper = mount(RulesView);
    await flushPromises();

    expect(fetch.calls.map((call) => call.path)).toEqual([
      "/api/rules?group=g1",
      "/api/join/list?group=g1",
    ]);
    expect(wrapper.find("#rule-overrides").exists()).toBe(false);
    fetch.restore();
  });
});
