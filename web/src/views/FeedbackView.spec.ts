import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session";
import { stubFetch, type FetchStub } from "@/test/fetch";
import FeedbackView from "@/views/FeedbackView.vue";

const GROUP_REF = { kind: "group" as const, officialId: "g1", label: "654321" };
const ITEM = {
  code: "#AB12CD",
  groupId: "g1",
  group: GROUP_REF,
  kind: "report",
  content: "反复发广告",
  targetQq: "10009",
  status: "pending",
  note: "",
  createdAt: "2026-12-23T00:00:00.000Z",
};

let fetch: FetchStub;

async function mountPage(level: number, item: object = ITEM) {
  setActivePinia(createPinia());
  useSessionStore().identity = {
    userId: "me",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    permissions: { platformLevel: 0, groups: [{ groupId: "g1", level, group: GROUP_REF }] },
  };
  fetch = stubFetch(({ method }) =>
    method === "GET"
      ? { body: { items: [item], pendingCount: 1, enabledGroups: [] } }
      : { body: { ok: true, message: "好了" } },
  );
  const wrapper = mount(FeedbackView, { global: { stubs: { RouterLink: true } } });
  await flushPromises();
  const click = async (label: string): Promise<void> => {
    await wrapper
      .findAll("button")
      .find((button) => button.text() === label)!
      .trigger("click");
    await flushPromises();
  };
  return { wrapper, click };
}

const writes = () => fetch.calls.filter(({ method }) => method !== "GET");

describe("FeedbackView", () => {
  afterEach(() => fetch.restore());

  it("审核员能处理，但不能开关；没有提交人时不显示那一行", async () => {
    const { wrapper, click } = await mountPage(120);
    expect(wrapper.text()).toContain("举报 10009");
    expect(wrapper.get(".queue-board").text()).not.toContain("提交人");
    expect(wrapper.get("#feedback-box button").attributes("disabled")).toBeDefined();

    await wrapper.get(".queue-board .do button:nth-of-type(2)").trigger("click");
    expect(writes()).toHaveLength(0);
    await wrapper.get("#feedback-note").setValue("已提醒");
    await click("确认");
    expect(writes()).toMatchObject([
      { method: "POST", path: "/api/feedback/%23AB12CD/done", body: { note: "已提醒" }, csrf: true },
    ]);
  });

  it("群管理员能看到提交人，能打开举报箱", async () => {
    const { wrapper, click } = await mountPage(130, {
      ...ITEM,
      submitter: { kind: "user", officialId: "u1", label: "10001" },
    });
    expect(wrapper.get(".queue-board").text()).toContain("提交人：10001");
    await click("打开");
    expect(writes()).toMatchObject([
      { method: "PUT", path: "/api/feedback/box", body: { group: "g1", enabled: true } },
    ]);
  });
});
