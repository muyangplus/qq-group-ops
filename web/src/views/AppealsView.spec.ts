import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session";
import { stubFetch } from "@/test/fetch";
import AppealsView from "@/views/AppealsView.vue";

const GROUP_REF = { kind: "group" as const, officialId: "g1", label: "50001" };

function appeal(): Record<string, unknown> {
  return {
    appealId: "a1",
    code: "#A1",
    punishmentId: "p1",
    punishmentCode: "#P1",
    groupId: "g1",
    group: GROUP_REF,
    userId: "u1",
    appellant: { kind: "user", officialId: "u1", label: "20002" },
    reason: "误触",
    status: "pending",
    createdAt: "2026-10-03T00:00:00.000Z",
    holdRemainingMinutes: 0,
    overdue: true,
  };
}

describe("AppealsView", () => {
  it("默认只看待处理；通过前要确认，确认后才发请求", async () => {
    setActivePinia(createPinia());
    useSessionStore().identity = {
      userId: "boss",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      permissions: { platformLevel: 240, groups: [] },
    };
    const fetch = stubFetch((call) =>
      call.method === "POST"
        ? { body: { ok: true, message: "已撤销处罚" } }
        : { body: { items: [appeal()], pendingCount: 1, holdMinutes: 30 } },
    );
    const wrapper = mount(AppealsView);
    await flushPromises();

    expect(fetch.calls[0]?.path).toContain("status=pending");
    expect(wrapper.get(".queue-board").text()).toContain("已超时");

    const click = async (label: string): Promise<void> => {
      await wrapper
        .findAll("button")
        .find((button) => button.text() === label)!
        .trigger("click");
      await flushPromises();
    };
    await click("通过");
    expect(wrapper.text()).toContain("不可逆");
    expect(fetch.calls.some((call) => call.method === "POST")).toBe(false);
    await click("确认通过");
    expect(fetch.calls.filter((call) => call.method === "POST")).toHaveLength(1);
    expect(fetch.calls.find((call) => call.method === "POST")?.csrf).toBe(true);
    fetch.restore();
  });
});
