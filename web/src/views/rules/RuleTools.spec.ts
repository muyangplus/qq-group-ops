import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session";
import { stubFetch } from "@/test/fetch";
import RulesView from "@/views/RulesView.vue";

/** 规则页的「分时段」「试一试」「改动记录」。 */

const night = { start: "23:00", end: "07:00", days: [], set: { floodMaxMessages: 5 } };
const VIEW = {
  groupId: "g1",
  group: { kind: "group" as const, officialId: "g1", label: "50001" },
  override: { groupId: "g1", keywords: ["甲", "乙"], schedules: [night] },
  settings: [],
  effective: {
    keywords: ["甲", "乙"],
    floodEnabled: true,
    floodMaxMessages: 12,
    blockLinks: false,
    escalationEnabled: true,
    schedules: [night],
  },
  activeSchedule: { time: "每天 23:00 到次日 07:00", rules: { floodMaxMessages: 5 } },
};
const HISTORY = {
  items: [
    {
      changeId: "c2",
      at: "2026-12-23T02:00:00Z",
      actorId: "admin",
      fields: [
        {
          field: "keywords",
          label: "关键词",
          before: { own: true, value: ["甲"] },
          after: { own: true, value: ["甲", "乙"] },
        },
      ],
      revert: { targets: [{ field: "keywords", to: { own: true, value: ["甲"] } }], conflicts: [] },
    },
    {
      changeId: "c1",
      at: "2026-12-23T01:00:00Z",
      actorId: "admin",
      fields: [
        {
          field: "floodMaxMessages",
          label: "刷屏条数",
          before: { own: false, value: 12 },
          after: { own: true, value: 20 },
        },
      ],
      revert: { targets: [], conflicts: ["floodMaxMessages"] },
    },
  ],
};

let restore: (() => void) | undefined;
afterEach(() => restore?.());

async function open(tab: string, level = 130) {
  setActivePinia(createPinia());
  useSessionStore().identity = {
    userId: "admin",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    permissions: {
      platformLevel: 0,
      groups: [{ groupId: "g1", level, group: VIEW.group }],
    },
  };
  const fetch = stubFetch((call) => {
    if (call.path.startsWith("/api/rules/history")) {
      return { body: HISTORY };
    }
    if (call.path === "/api/rules/revert") {
      return { body: { message: "已还原：关键词。" } };
    }
    if (call.path === "/api/rules/try") {
      return {
        body: {
          outcome: "punish",
          handling: "撤回消息",
          reasons: ["命中关键词：甲"],
          notes: ["刷屏按连续消息数判断，无法通过单条消息测试。"],
        },
      };
    }
    if (call.method === "PUT") {
      return { body: { message: "已更新群规则。", changes: [], fields: ["schedules"] } };
    }
    return { body: VIEW };
  });
  restore = fetch.restore;
  const wrapper = mount(RulesView);
  await flushPromises();
  await click(wrapper, tab);
  return { wrapper, fetch };
}

async function click(wrapper: VueWrapper, label: string): Promise<void> {
  await wrapper
    .findAll("button")
    .find((button) => button.text() === label)!
    .trigger("click");
  await flushPromises();
}

describe("时段规则", () => {
  it("正在时段里时，规则表单上方写明临时改用了什么", async () => {
    const { wrapper } = await open("规则");
    expect(wrapper.get("#rule-active-schedule").text()).toContain(
      "「每天 23:00 到次日 07:00」时段，临时使用：刷屏消息数：5 条",
    );
  });

  it("加一项开关时填和平时相反的值，提交的写法和单独设置时一样", async () => {
    const { wrapper, fetch } = await open("时段规则");
    await wrapper.get('[aria-label="第 1 个时段的规则"]').setValue("blockLinks");
    await click(wrapper, "周六");
    await click(wrapper, "保存时段");
    const put = fetch.calls.find((call) => call.method === "PUT")!;
    const body = put.body as { updates: Array<{ field: string; value: string }> };
    expect(body.updates[0]!.field).toBe("schedules");
    expect(JSON.parse(body.updates[0]!.value)).toEqual([
      {
        start: "23:00",
        end: "07:00",
        days: [6],
        set: { floodMaxMessages: "5", blockLinks: "on" },
      },
    ]);
  });
});

describe("规则测试", () => {
  it("显示如何处理和原因；换了内容旧结果就收起来", async () => {
    const { wrapper, fetch } = await open("规则测试");
    await wrapper.get("#rule-try-text").setValue("甲");
    await wrapper.get("form.try").trigger("submit");
    await flushPromises();
    const result = wrapper.get("#rule-try-result").text();
    expect(result).toContain("处理方式：撤回消息");
    expect(result).toContain("命中关键词：甲");
    expect(fetch.calls.at(-1)!.body).toEqual({
      group: "g1",
      kind: "message",
      text: "甲",
      newcomer: false,
      offenses: 0,
    });
    await wrapper.get("#rule-try-text").setValue("乙");
    expect(wrapper.find("#rule-try-result").exists()).toBe(false);
  });
});

describe("改动记录", () => {
  it("名单只写加减；后来又改过的不能点改回；确认后才提交", async () => {
    const { wrapper, fetch } = await open("改动记录");
    const list = wrapper.get("#rule-history");
    expect(list.text()).toContain("关键词：新增 乙");
    expect(list.text()).toContain("跟随全局（12 条） → 20 条");
    expect(list.text()).toContain("之后另有改动");
    expect(list.findAll("button")).toHaveLength(1);

    await click(wrapper, "还原");
    expect(wrapper.get("#rule-revert-diff").text()).toContain("删除 乙");
    expect(fetch.calls.some((call) => call.path === "/api/rules/revert")).toBe(false);
    await click(wrapper, "确认还原");
    expect(fetch.calls.find((call) => call.path === "/api/rules/revert")!.body).toEqual({
      group: "g1",
      changeId: "c2",
    });
    expect(wrapper.text()).toContain("已还原：关键词。");
  });

  it("只能查看的人不去请求记录", async () => {
    const { wrapper, fetch } = await open("改动记录", 120);
    expect(fetch.calls.some((call) => call.path.startsWith("/api/rules/history"))).toBe(false);
    expect(wrapper.text()).toContain("修改规则需要本群群管理员（130）");
  });
});
