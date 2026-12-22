import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session";
import { stubFetch, type FetchStub } from "@/test/fetch";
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

let fetch: FetchStub;

async function open(): Promise<VueWrapper> {
  signIn(240);
  fetch = stubFetch((call) =>
    call.method === "GET"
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
    expect(fetch.call(1)).toMatchObject({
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
    expect(fetch.call(1)).toMatchObject({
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
