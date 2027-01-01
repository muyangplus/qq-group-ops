import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session";
import { stubFetch, type FetchStub } from "@/test/fetch";
import PunishmentsView from "@/views/PunishmentsView.vue";

/** 处罚页：动作都要二次确认，禁言时长在弹窗里先校验，连带通过的申诉要说给操作者。 */
const GROUP_REF = { kind: "group" as const, officialId: "g1", label: "50001" };

function signIn(platformLevel: number, level: number): void {
  setActivePinia(createPinia());
  useSessionStore().identity = {
    userId: "me",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    permissions: { platformLevel, groups: [{ groupId: "g1", level, group: GROUP_REF }] },
  };
}

const RECORD = {
  recordId: "r1",
  code: "#P1",
  groupId: "g1",
  group: GROUP_REF,
  userId: "openid-target",
  target: { kind: "user", officialId: "openid-target", label: "10002" },
  actorId: "openid-actor",
  actor: { kind: "user", officialId: "openid-actor", label: "10001" },
  source: "manual",
  ruleReason: "刷屏",
  messageExcerpt: "",
  actions: "禁言 600 秒",
  detail: "ok",
  status: "active",
  createdAt: "2026-10-03T00:00:00.000Z",
  updatedAt: "2026-10-03T00:00:00.000Z",
};

function stub(failWrites = false): FetchStub {
  return stubFetch((call) => {
    if (call.method === "GET") {
      return { body: { total: 1, page: 1, pageSize: 30, items: [RECORD] } };
    }
    return failWrites
      ? { status: 400, body: { error: "bad_request", message: "官方接口拒绝" } }
      : { body: { ok: true, result: { ok: true, message: "已处理", acceptedAppeals: 2 } } };
  });
}

async function click(wrapper: VueWrapper, text: string): Promise<void> {
  await wrapper
    .findAll("button")
    .find((button) => button.text() === text)!
    .trigger("click");
  await flushPromises();
}

describe("PunishmentsView", () => {
  it("修改禁言时长：未选或不是整数在弹窗里拦住，改对后才发请求，回执带连带通过的申诉数", async () => {
    signIn(0, 120);
    const fetch = stub();
    const wrapper = mount(PunishmentsView);
    await flushPromises();
    // 非超管自动选中自己够 120 的群
    expect(fetch.call(0)?.path).toBe("/api/punishments?page=1&pageSize=30&group=g1");

    await click(wrapper, "修改禁言时长");
    // 什么都没选就确认：不能当成 0（= 解除禁言）发出去
    await click(wrapper, "确认修改");
    expect(wrapper.get("dialog .error").text()).toContain("请选择禁言时长");
    await wrapper.get("#punish-seconds").setValue("十分钟");
    await click(wrapper, "确认修改");
    expect(wrapper.get("dialog .error").text()).toContain("时长必须为整数");
    expect(fetch.calls).toHaveLength(1);

    // 常用时长点一下就填好，数字框跟着变；也可以接着改
    await click(wrapper, "1 小时");
    expect((wrapper.get("#punish-seconds").element as HTMLInputElement).value).toBe("1");
    await click(wrapper, "10 分钟");
    await click(wrapper, "确认修改");
    expect(fetch.call(1)).toMatchObject({
      method: "POST",
      path: "/api/punishments/%23P1/mute",
      body: { seconds: 600 },
      csrf: true,
    });
    expect(wrapper.get("p.ok").text()).toContain("2 条待处理申诉标记为已通过");
    expect(wrapper.find("dialog[open]").exists()).toBe(false);
    fetch.restore();
  });

  it("全局拉黑只给全局超管，请求带 scope=global", async () => {
    signIn(0, 130);
    let fetch = stub();
    let wrapper = mount(PunishmentsView);
    await flushPromises();
    expect(wrapper.text()).not.toContain("拉黑（全局）");
    fetch.restore();

    signIn(240, 0);
    fetch = stub();
    wrapper = mount(PunishmentsView);
    await flushPromises();
    await click(wrapper, "拉黑（全局）");
    expect(wrapper.get("dialog[open]").text()).toContain("不可逆");
    await wrapper.get("#punish-reason").setValue(" 广告 ");
    await click(wrapper, "确认全局拉黑");
    expect(fetch.call(1)?.body).toEqual({ scope: "global", reason: "广告" });

    await click(wrapper, "拉黑（全局）");
    await wrapper.get("#punish-days").setValue("30");
    await click(wrapper, "确认全局拉黑");
    expect(fetch.calls.filter((call) => call.method === "POST").at(-1)?.body).toEqual({
      scope: "global",
      days: 30,
    });
    fetch.restore();
  });

  it("失败不关弹窗：错误显示在页面上，输入还在；重新打开才清空", async () => {
    signIn(0, 120);
    const fetch = stub(true);
    const wrapper = mount(PunishmentsView);
    await flushPromises();

    await click(wrapper, "解除处罚");
    await wrapper.get("#punish-note").setValue("误判");
    await click(wrapper, "确认解除");
    expect(wrapper.get("p.error").text()).toBe("官方接口拒绝");
    expect(wrapper.find("dialog[open]").exists()).toBe(true);
    expect((wrapper.get("#punish-note").element as HTMLInputElement).value).toBe("误判");

    await click(wrapper, "取消");
    await click(wrapper, "解除处罚");
    expect((wrapper.get("#punish-note").element as HTMLInputElement).value).toBe("");
    fetch.restore();
  });
});
