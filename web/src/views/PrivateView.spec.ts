import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session";
import { stubFetch, type FetchReply, type FetchStub } from "@/test/fetch";
import PrivateView from "@/views/PrivateView.vue";

const FAQ = {
  id: "f1",
  question: "怎么报名",
  keywords: ["报名", "参加"],
  answer: "私信发 /activity",
  enabled: true,
  updatedBy: { kind: "user", officialId: "boss", label: "10001" },
  updatedAt: "2026-12-22T00:00:00.000Z",
};

function signIn(platformLevel: number): void {
  setActivePinia(createPinia());
  useSessionStore().identity = {
    userId: "boss",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    permissions: { platformLevel, groups: [] },
  };
}

const OURS = [
  { name: "活动", action: "/activity" },
  { name: "更多", items: [{ name: "常见问答", action: "/faq" }] },
];

let fetch: FetchStub;

async function open(
  menu: { state: string; current: unknown[]; restores?: boolean } = {
    state: "off",
    current: [],
  },
  menuReply?: FetchReply,
): Promise<VueWrapper> {
  signIn(240);
  const view = { ours: OURS, restores: false, ...menu };
  fetch = stubFetch((call) =>
    call.path.startsWith("/api/private/menu")
      ? call.method === "GET"
        ? { body: view }
        : (menuReply ?? {
            body: { ok: true, message: "已启用。", menu: { ...view, state: "on" } },
          })
      : call.method === "GET"
      ? { body: { faqs: [FAQ] } }
      : { body: { ok: true, message: "已保存。", faqs: [{ ...FAQ, enabled: false }] } },
  );
  const wrapper = mount(PrivateView);
  await flushPromises();
  return wrapper;
}

afterEach(() => fetch.restore());

describe("PrivateView 常见问答", () => {
  it("列出问题、回答和关键词", async () => {
    const wrapper = await open();
    const list = wrapper.get("#faq-list").text();
    expect(list).toContain("怎么报名");
    expect(list).toContain("私信发 /activity");
    expect(list).toContain("提到「报名」「参加」时回答");
  });

  it("新增：关键词按顿号和逗号拆开", async () => {
    const wrapper = await open();
    await wrapper.get("#faq-question").setValue("在哪交材料");
    await wrapper.get("#faq-keywords").setValue("材料、交表, 校外 访问，");
    await wrapper.get("#faq-answer").setValue("交到办公室");
    await wrapper.get("#faq-form").trigger("submit");
    await flushPromises();
    expect(fetch.call(2)).toMatchObject({
      method: "POST",
      path: "/api/private/faqs",
      body: {
        question: "在哪交材料",
        keywords: ["材料", "交表", "校外 访问"],
        answer: "交到办公室",
      },
    });
    expect(wrapper.get("#faq-notice").text()).toBe("已保存。");
    // 回执带回的新列表直接换上
    expect(wrapper.get("#faq-list").text()).toContain("已停用");
  });

  it("编辑：表单带出原内容，保存走 PUT", async () => {
    const wrapper = await open();
    await wrapper
      .findAll("#faq-list button")
      .find((button) => button.text() === "编辑")!
      .trigger("click");
    expect((wrapper.get("#faq-keywords").element as HTMLInputElement).value).toBe(
      "报名、参加",
    );
    await wrapper.get("#faq-form").trigger("submit");
    await flushPromises();
    expect(fetch.call(2)).toMatchObject({
      method: "PUT",
      path: "/api/private/faqs/f1",
      body: { keywords: ["报名", "参加"] },
    });
  });

  it("不是平台超管：不发请求，直接说明", async () => {
    signIn(0);
    fetch = stubFetch(() => ({ body: {} }));
    const wrapper = mount(PrivateView);
    await flushPromises();
    expect(fetch.calls).toHaveLength(0);
    expect(wrapper.text()).toContain("需要平台超管");
  });
});

describe("PrivateView 私信菜单", () => {
  const confirm = async (wrapper: VueWrapper): Promise<void> => {
    await wrapper
      .findAll("dialog button")
      .find((button) => button.text().startsWith("确认"))!
      .trigger("click");
    await flushPromises();
  };

  it("未启用：列出会显示的菜单，确认之后才发请求", async () => {
    const wrapper = await open();
    expect(wrapper.get("#menu-ours").text()).toContain("常见问答：/faq");
    await wrapper.get("#menu-enable").trigger("click");
    expect(fetch.calls).toHaveLength(2);
    await confirm(wrapper);
    expect(fetch.call(2)).toMatchObject({
      method: "POST",
      path: "/api/private/menu/enable",
      body: { replace: false },
      csrf: true,
    });
    expect(wrapper.get("#menu-state").text()).toBe("已启用");
    expect(wrapper.find("#menu-enable").exists()).toBe(false);
    expect(wrapper.find("#menu-disable").exists()).toBe(true);
  });

  it("别处配过菜单：列出现在的那份，确认后带 replace", async () => {
    const wrapper = await open({
      state: "other",
      current: [{ name: "官网", action: "https://example.com" }],
    });
    expect(wrapper.get("#menu-current").text()).toContain("官网");
    expect(wrapper.find("#menu-disable").exists()).toBe(false);
    await wrapper.get("#menu-enable").trigger("click");
    await confirm(wrapper);
    expect(fetch.call(2)?.body).toEqual({ replace: true });
  });

  it("QQ 不接受：弹窗里显示原因，状态不变", async () => {
    const wrapper = await open(undefined, {
      status: 424,
      body: { error: "qq_rejected", message: "QQ 没有给这个机器人开通私信菜单" },
    });
    await wrapper.get("#menu-enable").trigger("click");
    await confirm(wrapper);
    expect(wrapper.get("dialog").text()).toContain("没有给这个机器人开通");
    expect(wrapper.get("#menu-state").text()).toBe("未启用");
  });
});
