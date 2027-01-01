import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session";
import { stubFetch, type StubbedCall } from "@/test/fetch";
import ActivitiesView from "@/views/ActivitiesView.vue";

/**
 * 活动页（E2-c + P2 第四/五批）的组件测试：新建草稿、改字段、发布群绑定。
 *
 * 口径来自 docs/ADMIN-API.md 的 E1-k：字段写法与 `/activity set` 一致（`clear` 也能用），
 * 门槛 130；绑定数 > 1 才给「解绑」（最后一行会回落到归属群）。
 */
const GROUP_REF = { kind: "group" as const, officialId: "g1", label: "50001" };

function signIn(level: number): void {
  setActivePinia(createPinia());
  const session = useSessionStore();
  session.identity = {
    userId: "admin",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    permissions: { platformLevel: 0, groups: [{ groupId: "g1", level, group: GROUP_REF }] },
  };
}

function activityItem(capacity: number | undefined): Record<string, unknown> {
  return {
    activityId: "a1",
    code: "ACT001",
    title: "周三晚自习",
    groupId: "g1",
    status: "draft",
    registered: 0,
    createdAt: "2026-10-01T00:00:00.000Z",
    group: GROUP_REF,
    boundGroups: [GROUP_REF],
    ...(capacity !== undefined ? { capacity } : {}),
  };
}

const FIELDS = [
  {
    field: "capacity",
    label: "名额",
    kind: "number",
    aliases: ["capacity", "名额"],
    clearable: true,
    hint: "正整数；clear = 不限名额",
    notifiesParticipants: true,
  },
  {
    field: "waitlistPromotion",
    label: "递补方式",
    kind: "mode",
    aliases: ["waitlistpromotion", "递补"],
    clearable: true,
    hint: "auto 自动递补 / manual 手动释放；clear = 手动",
    notifiesParticipants: false,
  },
];

/** 页面挂载后的固定动作：等 `onMounted` 里的两个请求都落地。 */
async function mountView(): Promise<VueWrapper> {
  const wrapper = mount(ActivitiesView);
  await flushPromises();
  return wrapper;
}

describe("ActivitiesView", () => {
  it("列表渲染 + 字段目录进下拉（字段表来自服务端），绑定数 = 1 时不给「解绑」", async () => {
    signIn(130);
    const fetch = stubFetch((call: StubbedCall) => {
      if (call.path.startsWith("/api/activities/fields")) {
        return { body: { fields: FIELDS } };
      }
      return { body: { total: 1, page: 1, pageSize: 20, items: [activityItem(undefined)] } };
    });

    const wrapper = await mountView();

    expect(wrapper.text()).toContain("周三晚自习");
    const options = wrapper
      .get("#activity-field-ACT001")
      .findAll("option")
      .map((option) => option.text());
    expect(options).toContain("名额");
    expect(options).toContain("递补方式");
    // 还没选时停在提示项上，而不是一片空白
    const select = wrapper.get("#activity-field-ACT001").element as HTMLSelectElement;
    expect(select.selectedOptions[0]?.text).toBe("选择要修改的项");
    // 只绑了归属群（1 个）：不能解绑
    expect(wrapper.find(".bound-groups li").exists()).toBe(true);
    expect(wrapper.find(".bound-groups button").exists()).toBe(false);
    fetch.restore();
  });

  it("改字段：写法与 /activity set 一致，回执显示「旧值 → 新值」并刷新列表", async () => {
    signIn(130);
    let capacity: number | undefined = undefined;
    const fetch = stubFetch((call: StubbedCall) => {
      if (call.method === "PUT" && call.path === "/api/activities/ACT001") {
        const body = call.body as { field: string; value: string };
        expect(body).toEqual({ field: "capacity", value: "10" });
        capacity = Number(body.value);
        return {
          body: {
            ok: true,
            activity: activityItem(capacity),
            field: "capacity",
            fieldLabel: "名额",
            before: "不限",
            after: "10",
            message: "**结果**：已更新 capacity。",
          },
        };
      }
      if (call.path.startsWith("/api/activities/fields")) {
        return { body: { fields: FIELDS } };
      }
      return {
        body: { total: 1, page: 1, pageSize: 20, items: [activityItem(capacity)] },
      };
    });

    const wrapper = await mountView();
    await wrapper.get("#activity-field-ACT001").setValue("capacity");
    await wrapper.get("#activity-value-ACT001").setValue("10");
    await wrapper.get("#activity-field-save-ACT001").trigger("click");
    await flushPromises();

    // 写操作要带 CSRF 头（api/client.ts 统一加）
    expect(fetch.calls.find((call) => call.method === "PUT")).toMatchObject({
      method: "PUT",
      path: "/api/activities/ACT001",
      csrf: true,
    });
    expect(wrapper.get(".ok").text()).toContain("名额");
    expect(wrapper.get(".ok").text()).toContain("不限 → 10");
    // 保存后重新拉列表：新名额显示出来
    expect(wrapper.text()).toContain("/ 10");
    fetch.restore();
  });

  it("新建时一起填时间和名额：建好后逐项存；有一项没存上只说明那一项", async () => {
    signIn(130);
    const created = { ...activityItem(undefined), code: "NEW001" };
    const fetch = stubFetch((call: StubbedCall) => {
      if (call.method === "POST") {
        return {
          body: { ok: true, activity: created, boundGroups: [GROUP_REF], message: "已新建活动草稿。" },
        };
      }
      if (call.method === "PUT") {
        return (call.body as { field: string }).field === "capacity"
          ? { status: 400, body: { error: { code: "bad_request", message: "名额太大" } } }
          : { body: { ok: true, activity: created, field: "startAt", fieldLabel: "", before: "", after: "", message: "" } };
      }
      return call.path.startsWith("/api/activities/fields")
        ? { body: { fields: FIELDS } }
        : { body: { total: 1, page: 1, pageSize: 20, items: [created] } };
    });

    const wrapper = await mountView();
    await wrapper.get("#activity-new-title").setValue("周三晚自习");
    await wrapper.get("#activity-new-startAt").setValue("2027-01-10T14:00");
    await wrapper.get("#activity-new-capacity").setValue("999999");
    await wrapper.findAll("button").find((button) => button.text() === "新建活动")!.trigger("click");
    await flushPromises();

    expect(fetch.calls.filter((call) => call.method === "PUT").map((call) => call.body)).toEqual([
      { field: "startAt", value: "2027-01-10 14:00" },
      { field: "capacity", value: "999999" },
    ]);
    expect(fetch.calls.filter((call) => call.method === "POST")).toHaveLength(1);
    expect(wrapper.get(".error").text()).toContain("名额保存失败");
    expect(wrapper.get(".ok").text()).toContain("已新建活动草稿");
    // 接着填别的：新建的那张卡片已经展开
    expect(wrapper.get("details.activity-edit").attributes("open")).toBeDefined();
    fetch.restore();
  });

  it("新建活动：标题为空时按钮禁用；点一下发的是草稿请求（POST /api/activities）", async () => {
    signIn(130);
    const fetch = stubFetch((call: StubbedCall) => {
      if (call.method === "POST") {
        return {
          body: {
            ok: true,
            activity: { ...activityItem(undefined), code: "NEW001" },
            boundGroups: [GROUP_REF],
            message: "已新建活动草稿 #NEW001「周三晚自习」。",
          },
        };
      }
      if (call.path.startsWith("/api/activities/fields")) {
        return { body: { fields: FIELDS } };
      }
      return { body: { total: 0, page: 1, pageSize: 20, items: [] } };
    });

    const wrapper = await mountView();
    const button = wrapper
      .findAll("button")
      .find((candidate) => candidate.text() === "新建活动");
    expect(button, "找不到「新建活动」按钮").toBeDefined();
    // 归属群 + 标题都填了才让点（少一个都是草稿的硬前提）
    expect(button!.attributes("disabled")).toBeDefined();

    await wrapper.get("#activity-new-group").setValue("g1");
    expect(button!.attributes("disabled")).toBeDefined();
    await wrapper.get("#activity-new-title").setValue("周三晚自习");
    expect(button!.attributes("disabled")).toBeUndefined();

    await button!.trigger("click");
    await flushPromises();

    const post = fetch.calls.find((call) => call.method === "POST");
    expect(post).toMatchObject({
      path: "/api/activities",
      body: { group: "g1", title: "周三晚自习" },
      csrf: true,
    });
    expect(wrapper.get(".ok").text()).toContain("草稿");
    fetch.restore();
  });

  it("门槛：本群 120（审核员）看到列表，但新建 / 绑定 / 改字段都不可操作", async () => {
    signIn(120);
    const fetch = stubFetch((call: StubbedCall) => {
      if (call.path.startsWith("/api/activities/fields")) {
        return { body: { fields: FIELDS } };
      }
      return { body: { total: 1, page: 1, pageSize: 20, items: [activityItem(20)] } };
    });

    const wrapper = await mountView();

    expect(wrapper.text()).toContain("周三晚自习");
    // 够 120 能看列表，但没有任何可管理的群：新建的归属群下拉是空的、改字段那块不渲染
    expect(wrapper.find("#activity-field-ACT001").exists()).toBe(false);
    expect(wrapper.get("#activity-new-group").attributes("disabled")).toBeDefined();
    fetch.restore();
  });

  it("取消活动要先确认，确认后才发请求", async () => {
    signIn(130);
    let people: Record<string, number> = {};
    const fetch = stubFetch((call: StubbedCall) => {
      if (call.path.startsWith("/api/activities/fields")) {
        return { body: { fields: FIELDS } };
      }
      return call.method === "GET"
        ? { body: { total: 1, page: 1, pageSize: 20, items: [{ ...activityItem(20), ...people }] } }
        : { body: { result: { status: "cancelled", message: "活动已取消" } } };
    });
    const wrapper = await mountView();
    const click = async (label: string): Promise<void> => {
      await wrapper
        .findAll("button")
        .find((button) => button.text() === label)!
        .trigger("click");
      await flushPromises();
    };

    await click("取消活动");
    expect(fetch.calls.some((call) => call.method !== "GET")).toBe(false);
    await click("确认取消活动");
    const writes = (): StubbedCall[] =>
      fetch.calls.filter((call) => call.method !== "GET");
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({
      path: "/api/activities/ACT001/cancel",
      body: { notify: false },
      csrf: true,
    });

    // 有人报名：写明通知人数（含候补），默认通知，也可以不通知
    people = { registered: 3, waitlisted: 2 };
    await click("刷新");
    await click("取消活动");
    expect(wrapper.text()).toContain("私信通知 5 人");
    await click("取消活动并通知");
    expect(writes()[1]).toMatchObject({ body: { notify: true } });
    await click("取消活动");
    await wrapper.findAll('input[type="radio"]')[1]!.setValue();
    await click("仅取消活动");
    expect(writes()[2]).toMatchObject({ body: { notify: false } });
    fetch.restore();
  });

  it("开放报名先列出要发往的群，可以改为只开放", async () => {
    signIn(130);
    const other = { kind: "group" as const, officialId: "g2", label: "50002" };
    const fetch = stubFetch((call: StubbedCall) => {
      if (call.path.startsWith("/api/activities/fields")) {
        return { body: { fields: FIELDS } };
      }
      return call.method === "GET"
        ? {
            body: {
              total: 1,
              page: 1,
              pageSize: 20,
              items: [{ ...activityItem(20), boundGroups: [GROUP_REF, other] }],
            },
          }
        : { body: { ok: true, status: "open", message: "已开放报名。" } };
    });
    const wrapper = await mountView();
    const click = async (label: string): Promise<void> => {
      await wrapper
        .findAll("button")
        .find((button) => button.text() === label)!
        .trigger("click");
      await flushPromises();
    };
    const writes = (): StubbedCall[] =>
      fetch.calls.filter((call) => call.method !== "GET");

    await click("开放报名");
    expect(writes()).toHaveLength(0);
    expect(wrapper.text()).toContain("发送到 2 个群");
    expect(wrapper.text()).toContain("50001、50002");
    expect(wrapper.text()).not.toContain("@全体成员");
    await click("开放并发送卡片");
    expect(writes()[0]).toMatchObject({
      path: "/api/activities/ACT001/open",
      body: { sendCards: true },
    });

    await click("开放报名");
    await wrapper.findAll('input[type="radio"]')[1]!.setValue();
    await click("仅开放报名");
    expect(writes()[1]).toMatchObject({ body: { sendCards: false } });
    fetch.restore();
  });

  it("附加问题逐题编辑，保存成指令写法", async () => {
    signIn(130);
    const fields = [
      {
        field: "questions",
        label: "报名附加问题",
        kind: "questions",
        aliases: ["questions"],
        clearable: true,
        hint: "",
        notifiesParticipants: false,
      },
    ];
    const fetch = stubFetch((call: StubbedCall) => {
      if (call.path.startsWith("/api/activities/fields")) {
        return { body: { fields } };
      }
      return call.method === "GET"
        ? {
            body: {
              total: 1,
              page: 1,
              pageSize: 20,
              items: [{ ...activityItem(20), questions: "组别=A组/B组" }],
            },
          }
        : { body: { fieldLabel: "报名附加问题", before: "", after: "", message: "" } };
    });
    const wrapper = await mountView();
    await wrapper.get("#activity-field-ACT001").setValue("questions");
    expect(wrapper.text()).toContain("报名时需填写：组别A组 / B组");
    await wrapper.findAll("button").find((button) => button.text() === "添加题目")!.trigger("click");
    await wrapper.get('[aria-label="第 2 题"]').setValue("备注");
    await wrapper.findAll('input[type="checkbox"]').at(-1)!.setValue(true);
    await wrapper.get("#activity-field-save-ACT001").trigger("click");
    await flushPromises();
    const write = fetch.calls.find((call) => call.method === "PUT")!;
    expect(write.body).toEqual({ field: "questions", value: "组别=A组/B组；备注（选填）" });
    fetch.restore();
  });

  it("复制活动：可以改标题，提交后显示回执", async () => {
    signIn(130);
    const fetch = stubFetch((call: StubbedCall) => {
      if (call.path.startsWith("/api/activities/fields")) {
        return { body: { fields: FIELDS } };
      }
      return call.method === "GET"
        ? { body: { total: 1, page: 1, pageSize: 20, items: [activityItem(20)] } }
        : { body: { activity: activityItem(20), boundGroups: [], message: "已复制为新草稿" } };
    });
    const wrapper = await mountView();
    const click = async (text: string): Promise<void> => {
      await wrapper.findAll("button").find((button) => button.text() === text)!.trigger("click");
      await flushPromises();
    };
    await click("复制活动");
    const title = wrapper.get("#activity-copy-title");
    expect((title.element as HTMLInputElement).value).toBe("周三晚自习");
    await title.setValue("周四晚自习");
    await click("复制为草稿");
    expect(fetch.calls.find((call) => call.method === "POST")).toMatchObject({
      path: "/api/activities/ACT001/copy",
      body: { title: "周四晚自习" },
    });
    expect(wrapper.text()).toContain("已复制为新草稿");
    fetch.restore();
  });

  it("分享：显示二维码、链接和短码；没开放报名时说明；失败时写原因", async () => {
    signIn(130);
    let fail = false;
    const fetch = stubFetch((call: StubbedCall) => {
      if (call.path.startsWith("/api/activities/fields")) {
        return { body: { fields: FIELDS } };
      }
      if (call.method === "GET") {
        return { body: { total: 1, page: 1, pageSize: 20, items: [activityItem(20)] } };
      }
      return fail
        ? { status: 424, body: { error: "qq_rejected", message: "QQ 未返回分享链接" } }
        : {
            body: {
              code: "ACT001",
              title: "周三晚自习",
              status: "draft",
              url: "https://qun.qq.com/x",
            },
          };
    });
    const wrapper = await mountView();
    const click = async (text: string): Promise<void> => {
      await wrapper.findAll("button").find((button) => button.text() === text)!.trigger("click");
      await flushPromises();
    };
    await click("分享和二维码");
    expect(wrapper.get("img.qr").attributes("src")).toMatch(/^data:image\/svg\+xml,/u);
    expect((wrapper.get(".share-url").element as HTMLInputElement).value).toBe(
      "https://qun.qq.com/x",
    );
    expect(wrapper.text()).toContain("/activity #ACT001");
    expect(wrapper.text()).toContain("未开放报名");

    await click("关闭");
    fail = true;
    await click("分享和二维码");
    expect(wrapper.find("img.qr").exists()).toBe(false);
    expect(wrapper.text()).toContain("QQ 未返回分享链接");
    fetch.restore();
  });

  it("开始前提醒用下拉选，未填开始时间时说明", async () => {
    signIn(130);
    const fields = [
      {
        field: "remindBefore",
        label: "开始前私信提醒",
        kind: "lead",
        aliases: ["remindbefore"],
        clearable: true,
        hint: "",
        notifiesParticipants: false,
      },
    ];
    const fetch = stubFetch((call: StubbedCall) => {
      if (call.path.startsWith("/api/activities/fields")) {
        return { body: { fields } };
      }
      return call.method === "GET"
        ? { body: { total: 1, page: 1, pageSize: 20, items: [activityItem(20)] } }
        : { body: { fieldLabel: "开始前私信提醒", before: "不提醒", after: "提前 1 小时", message: "" } };
    });
    const wrapper = await mountView();
    await wrapper.get("#activity-field-ACT001").setValue("remindBefore");
    expect(wrapper.text()).toContain("尚未设置开始时间");
    await wrapper.get("#activity-value-ACT001").setValue("1小时");
    await wrapper.get("#activity-field-save-ACT001").trigger("click");
    await flushPromises();
    expect(fetch.calls.find((call) => call.method === "PUT")!.body).toEqual({
      field: "remindBefore",
      value: "1小时",
    });
    fetch.restore();
  });
});
