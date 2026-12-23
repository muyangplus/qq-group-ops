import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";

import { stubFetch, type FetchStub } from "@/test/fetch";
import RuleJoinList from "@/views/rules/RuleJoinList.vue";
import type { RulesPage } from "@/views/rules/useRulesPage";

const LIST = {
  total: 2,
  classes: [{ className: "材化2211", count: 2 }],
  uploadedBy: { kind: "user", officialId: "admin", label: "10001" },
  uploadedAt: "2026-12-23T04:00:00.000Z",
  deleteAt: "2027-01-22T04:00:00.000Z",
};
const LIMITS = { groupId: "g1", maxEntries: 5000, maxKeepDays: 180 };

const pageOf = (over: Partial<RulesPage> = {}): RulesPage =>
  ({ groupId: "g1", groupName: "50001", canEdit: true, isGlobal: false, ...over }) as RulesPage;

const button = (wrapper: VueWrapper, label: string) =>
  wrapper.findAll("button").find((item) => item.text() === label)!;

describe("本群名单", () => {
  let fetch: FetchStub;
  afterEach(() => fetch.restore());

  it("粘贴后只提交姓名和班级，学号不出浏览器", async () => {
    fetch = stubFetch(({ method }) => ({
      body:
        method === "GET"
          ? { ...LIMITS, list: null }
          : { ...LIMITS, list: LIST, message: "已导入 2 人。" },
    }));
    const wrapper = mount(RuleJoinList, { props: { page: pageOf() } });
    await flushPromises();
    await button(wrapper, "导入名单").trigger("click");
    await wrapper
      .get("#join-list-text")
      .setValue("学号\t姓名\t班级\n10000000001\t张三\t材化2211\n10000000002\t李四\t材化2211");
    await button(wrapper, "导入 2 人").trigger("click");
    await flushPromises();

    const put = fetch.calls.at(-1)!;
    expect(put).toMatchObject({ method: "PUT", path: "/api/join/list" });
    expect(put.body).toEqual({
      group: "g1",
      keepDays: 30,
      entries: [
        { name: "张三", className: "材化2211" },
        { name: "李四", className: "材化2211" },
      ],
    });
    expect(wrapper.text()).toContain("已导入 2 人");
    expect(wrapper.text()).toContain("材化2211 2 人");
    // 关掉以后不留着粘贴的内容
    expect((wrapper.get("#join-list-text").element as HTMLTextAreaElement).value).toBe("");
  });

  it("没粘贴就点导入：给提示，不发请求", async () => {
    fetch = stubFetch(() => ({ body: { ...LIMITS, list: null } }));
    const wrapper = mount(RuleJoinList, { props: { page: pageOf() } });
    await flushPromises();
    await button(wrapper, "导入名单").trigger("click");
    await button(wrapper, "导入").trigger("click");
    expect(wrapper.text()).toContain("先粘贴名单");
    expect(fetch.calls).toHaveLength(1);
  });

  it("删除名单要确认", async () => {
    fetch = stubFetch(({ method }) => ({
      body:
        method === "DELETE"
          ? { ...LIMITS, list: null, message: "已删除名单（2 人）。" }
          : { ...LIMITS, list: LIST },
    }));
    const wrapper = mount(RuleJoinList, { props: { page: pageOf() } });
    await flushPromises();
    await button(wrapper, "删除名单").trigger("click");
    expect(fetch.calls).toHaveLength(1);
    await button(wrapper, "删除").trigger("click");
    await flushPromises();
    expect(fetch.calls.at(-1)).toMatchObject({ method: "DELETE", path: "/api/join/list?group=g1" });
    expect(wrapper.text()).toContain("还没有名单");
  });

  it("审核员和全局默认页不显示，也不去读", async () => {
    fetch = stubFetch(() => ({ body: {} }));
    for (const over of [{ canEdit: false }, { isGlobal: true }]) {
      const wrapper = mount(RuleJoinList, { props: { page: pageOf(over) } });
      await flushPromises();
      expect(wrapper.find("#join-list").exists()).toBe(false);
    }
    expect(fetch.calls).toEqual([]);
  });
});
