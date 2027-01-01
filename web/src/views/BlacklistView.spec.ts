import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session";
import { stubFetch, type FetchStub } from "@/test/fetch";
import BlacklistView from "@/views/BlacklistView.vue";

/** 黑名单页：严格群维度；加入 / 解除都要二次确认；全局那组按权限显示。 */
const GROUP_REF = { kind: "group" as const, officialId: "g1", label: "50001" };

function signIn(platformLevel: number, groups = ["g1"]): void {
  setActivePinia(createPinia());
  useSessionStore().identity = {
    userId: "me",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    permissions: {
      platformLevel,
      groups: groups.map((groupId) => ({ groupId, level: 120, group: GROUP_REF })),
    },
  };
}

function entry(scope: "group" | "global", id: string): Record<string, unknown> {
  return {
    scope,
    groupId: scope === "group" ? "g1" : "",
    userId: `openid-${id}`,
    user: { kind: "user", officialId: `openid-${id}`, label: id },
    reason: "",
    actorId: "openid-actor",
    actor: { kind: "user", officialId: "openid-actor", label: "10001" },
    source: "manual",
    createdAt: "2026-10-03T00:00:00.000Z",
  };
}

function stub(globalVisible: boolean): FetchStub {
  return stubFetch((call) =>
    call.method === "GET"
      ? {
          body: {
            groupId: "g1",
            group: GROUP_REF,
            entries: [entry("group", "10002")],
            globalEntries: globalVisible ? [entry("global", "10003")] : [],
            globalVisible,
          },
        }
      : { body: { ok: true, result: { ok: true, message: "已处理，移出 1 个群" } } },
  );
}

async function click(wrapper: VueWrapper, text: string, index = 0): Promise<void> {
  await wrapper
    .findAll("button")
    .filter((button) => button.text() === text)
    [index]!.trigger("click");
  await flushPromises();
}

describe("BlacklistView", () => {
  it("一个群都没有：不发请求，说明要先选群", async () => {
    signIn(240, []);
    const fetch = stub(true);
    const wrapper = mount(BlacklistView);
    await flushPromises();
    expect(fetch.calls).toHaveLength(0);
    // 没有选群时本群拉黑也点不了
    await wrapper.get("#blacklist-target").setValue("10002");
    expect(
      wrapper.findAll("button").find((button) => button.text() === "加入黑名单")!
        .attributes("disabled"),
    ).toBeDefined();
    fetch.restore();
  });

  it("加入本群：确认后才发请求，成功后显示回执、清空输入并刷新", async () => {
    signIn(0);
    const fetch = stub(false);
    const wrapper = mount(BlacklistView);
    await flushPromises();
    expect(wrapper.text()).toContain("全局黑名单仅全局超管（240）可见");
    expect(wrapper.get("#blacklist-scope").findAll("option")).toHaveLength(1);

    await wrapper.get("#blacklist-target").setValue(" 10002 ");
    await click(wrapper, "加入黑名单");
    expect(fetch.calls).toHaveLength(1);
    await click(wrapper, "确认拉黑");

    expect(fetch.call(1)).toMatchObject({
      method: "POST",
      path: "/api/blacklist",
      body: { scope: "group", group: "g1", userId: "10002" },
      csrf: true,
    });
    expect(fetch.call(2)?.path).toBe("/api/blacklist?group=g1");
    expect(wrapper.get("p.ok").text()).toContain("移出 1 个群");
    expect((wrapper.get("#blacklist-target").element as HTMLInputElement).value).toBe("");
    fetch.restore();
  });

  it("可以只拉黑一段时间：天数未填对时不能提交；名单写出什么时候到期", async () => {
    signIn(0);
    const fetch = stubFetch((call) =>
      call.method === "GET"
        ? {
            body: {
              groupId: "g1",
              group: GROUP_REF,
              entries: [
                entry("group", "10002"),
                { ...entry("group", "10004"), expiresAt: "2027-01-22T04:00:00.000Z" },
              ],
              globalEntries: [],
              globalVisible: false,
            },
          }
        : { body: { ok: true, result: { ok: true, message: "已处理" } } },
    );
    const wrapper = mount(BlacklistView);
    await flushPromises();
    expect(wrapper.text()).toContain("永久");
    expect(wrapper.text()).toMatch(/2027-01-22 \d\d:00 到期/u);

    await wrapper.get("#blacklist-target").setValue("10002");
    await wrapper.get("#blacklist-days").setValue("custom");
    const add = wrapper.findAll("button").find((button) => button.text() === "加入黑名单")!;
    for (const wrong of ["", "0", "1.5", "3651"]) {
      await wrapper.get('input[aria-label="天数"]').setValue(wrong);
      expect(add.attributes("disabled")).toBeDefined();
    }
    await wrapper.get('input[aria-label="天数"]').setValue("45");
    await click(wrapper, "加入黑名单");
    expect(wrapper.get("dialog[open]").text()).toContain("45 天后自动到期");
    await click(wrapper, "确认拉黑");
    expect(fetch.call(1)?.body).toMatchObject({ userId: "10002", days: 45 });
    fetch.restore();
  });

  it("解除：本群带 group，全局不带", async () => {
    signIn(240);
    const fetch = stub(true);
    const wrapper = mount(BlacklistView);
    await flushPromises();

    await click(wrapper, "解除", 0);
    await click(wrapper, "确认解除");
    await click(wrapper, "解除", 1);
    await click(wrapper, "确认解除");

    expect(
      fetch.calls.filter((call) => call.method === "DELETE").map((call) => call.path),
    ).toEqual([
      "/api/blacklist/openid-10002?scope=group&group=g1",
      "/api/blacklist/openid-10003?scope=global",
    ]);
    fetch.restore();
  });
});
