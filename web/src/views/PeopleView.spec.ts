import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter, RouterView, type Router } from "vue-router";

import { useSessionStore } from "@/stores/session";
import { stubFetch, type FetchStub } from "@/test/fetch";
import PeopleView from "@/views/PeopleView.vue";
import PersonView from "@/views/PersonView.vue";

/** 查人：搜到一个直接进，搜到几个先列出来；记录页上能当场处理。 */
const GROUP = { kind: "group" as const, officialId: "g1", label: "50001" };
const user = (id: string, label: string) => ({ kind: "user", officialId: id, label, externalId: label });

const match = (id: string, label: string, more: object = {}) => ({
  userId: id,
  user: user(id, label),
  pending: 0,
  punishments: 0,
  activePunishments: 0,
  appeals: 0,
  blacklisted: false,
  lastAt: "2026-10-03T00:00:00.000Z",
  ...more,
});

const PERSON = {
  userId: "u1",
  user: user("u1", "10001"),
  pending: [],
  punishments: [
    {
      recordId: "r1",
      code: "#P1",
      groupId: "g1",
      group: GROUP,
      userId: "u1",
      target: user("u1", "10001"),
      actorId: "mod",
      actor: user("mod", "10009"),
      source: "manual",
      ruleReason: "刷屏",
      messageExcerpt: "",
      actions: "禁言 600 秒",
      detail: "ok",
      status: "active",
      createdAt: "2026-10-03T00:00:00.000Z",
      updatedAt: "2026-10-03T00:00:00.000Z",
    },
  ],
  appeals: [],
  blacklist: [],
  globalBlacklistVisible: false,
  audit: [],
  auditTotal: 0,
};

async function open(path: string, items: object[]): Promise<{
  wrapper: VueWrapper;
  router: Router;
  fetch: FetchStub;
}> {
  setActivePinia(createPinia());
  useSessionStore().identity = {
    userId: "me",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    permissions: { platformLevel: 0, groups: [{ groupId: "g1", level: 120, group: GROUP }] },
  };
  const fetch = stubFetch((call) => {
    if (call.method === "POST") {
      return { body: { ok: true, result: { ok: true, message: "已解除", acceptedAppeals: 0 } } };
    }
    return { body: call.path.startsWith("/api/people?") ? { items } : PERSON };
  });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/people", name: "people", component: PeopleView, props: (to) => ({ q: String(to.query["q"] ?? "") }) },
      { path: "/people/:userId", name: "person", component: PersonView, props: true },
      { path: "/blacklist", name: "blacklist", component: { template: "<div />" } },
      { path: "/audit", name: "audit", component: { template: "<div />" } },
    ],
  });
  await router.push(path);
  const wrapper = mount(RouterView, {
    global: { plugins: [router], stubs: { RouterLink: false } },
  });
  await flushPromises();
  return { wrapper, router, fetch };
}

describe("成员查询", () => {
  it("只有一个人对得上：直接进他的记录", async () => {
    const { wrapper, router, fetch } = await open("/people", [match("u1", "10001")]);
    expect(fetch.calls).toHaveLength(0);

    await wrapper.get("#people-query").setValue(" 10001 ");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(fetch.call(0)?.path).toBe("/api/people?q=10001");
    expect(router.currentRoute.value.path).toBe("/people/u1");
    fetch.restore();
  });

  it("好几个人：列出来并说清各自的情况；从记录页退回来结果还在，不会又跳走", async () => {
    const { wrapper, router, fetch } = await open("/people?q=kevin", [
      match("u1", "10001", { punishments: 2, activePunishments: 1, blacklisted: true }),
      match("u2", "10002"),
    ]);
    const rows = wrapper.findAll(".record");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.text()).toContain("在黑名单中，被处罚 2 次（1 次仍在生效）");
    expect(rows[1]!.text()).toContain("无处罚记录");
    expect(router.currentRoute.value.name).toBe("people");
    fetch.restore();
  });

  it("记录页：直接拉黑该成员，默认选他有记录的群，不用再去黑名单页", async () => {
    const { wrapper, router, fetch } = await open("/people/u1", []);
    const click = async (text: string): Promise<void> => {
      await wrapper.findAll("button").find((button) => button.text() === text)!.trigger("click");
      await flushPromises();
    };
    await click("拉黑");
    expect((wrapper.get("#person-block-group").element as HTMLSelectElement).value).toBe("g1");
    // 不是平台超管：没有「所有已绑定群」
    expect(wrapper.get("#person-block-group").text()).not.toContain("所有已绑定群");
    await wrapper.get("#person-block-reason").setValue("反复发广告");
    expect(fetch.calls.some((call) => call.method === "POST")).toBe(false);
    await click("确认拉黑");
    expect(fetch.calls.find((call) => call.method === "POST")).toMatchObject({
      path: "/api/blacklist",
      body: { scope: "group", group: "g1", userId: "u1", reason: "反复发广告" },
    });
    expect(router.currentRoute.value.path).toBe("/people/u1");
    fetch.restore();
  });

  it("记录页：处罚能当场解除，照样要确认，完了自动刷新", async () => {
    const { wrapper, fetch } = await open("/people/u1", []);
    expect(wrapper.text()).toContain("被处罚 1 次，1 次仍在生效");
    expect(wrapper.text()).toContain("禁言 10 分钟");

    const click = async (text: string): Promise<void> => {
      await wrapper.findAll("button").find((button) => button.text() === text)!.trigger("click");
      await flushPromises();
    };
    await click("解除处罚");
    expect(fetch.calls.some((call) => call.method === "POST")).toBe(false);
    await click("确认解除");
    expect(fetch.calls.find((call) => call.method === "POST")?.path).toBe(
      "/api/punishments/%23P1/release",
    );
    expect(wrapper.get("p.ok").text()).toContain("已解除");
    expect(fetch.calls.filter((call) => call.path === "/api/people/u1")).toHaveLength(2);
    fetch.restore();
  });
});
