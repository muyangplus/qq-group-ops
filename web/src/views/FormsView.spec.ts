import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session";
import { stubFetch, type FetchStub } from "@/test/fetch";
import FormsView from "@/views/FormsView.vue";

const GROUP_REF = { kind: "group" as const, officialId: "g1", label: "654321" };
const USER_REF = { kind: "user" as const, officialId: "u1", label: "10001" };
const ITEM = {
  code: "#AB12CD",
  groupId: "g1",
  group: GROUP_REF,
  title: "班服登记",
  intro: "",
  questions: "尺码=S/M；备注（选填）",
  open: true,
  count: 1,
  createdBy: USER_REF,
  createdAt: "2026-12-23T00:00:00.000Z",
  endsAt: "2026-12-30T00:00:00.000Z",
};

let fetch: FetchStub;

async function mountPage() {
  const wrapper = mount(FormsView);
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

describe("FormsView", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useSessionStore().identity = {
      userId: "admin",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      permissions: { platformLevel: 0, groups: [{ groupId: "g1", level: 130, group: GROUP_REF }] },
    };
    fetch = stubFetch(({ method, path }) => {
      if (method !== "GET") {
        return { body: { ok: true, message: "好了", form: ITEM } };
      }
      return path.startsWith("/api/forms?")
        ? { body: { items: [ITEM], retentionDays: 90 } }
        : {
            body: {
              form: ITEM,
              columns: ["尺码", "备注"],
              submissions: [
                { userId: "u1", user: USER_REF, answers: ["M", ""], updatedAt: ITEM.createdAt },
              ],
            },
          };
    });
  });
  afterEach(() => fetch.restore());

  it("新建：未填写题目时不带 clear，写了就按约定的写法提交", async () => {
    const { wrapper } = await mountPage();
    await wrapper.get("#form-title").setValue("登记");
    await wrapper.get('input[aria-label="第 1 题"]').setValue("姓名");
    await wrapper.get("#form-editor").trigger("submit");
    await flushPromises();
    expect(writes()[0]).toMatchObject({
      method: "POST",
      path: "/api/forms",
      csrf: true,
      body: { group: "g1", title: "登记", intro: "", questions: "姓名" },
    });
    expect(Date.parse((writes()[0]!.body as { endsAt: string }).endsAt)).toBeGreaterThan(Date.now());

    // 存好之后题目也清空
    expect(wrapper.get<HTMLInputElement>('input[aria-label="第 1 题"]').element.value).toBe("");
    await wrapper.get("#form-editor").trigger("submit");
    await flushPromises();
    expect(writes()[1]?.body).toMatchObject({ questions: "" });
  });

  it("修改时带出原来的题目", async () => {
    const { wrapper, click } = await mountPage();
    await click("修改");
    expect(wrapper.get<HTMLInputElement>('input[aria-label="第 1 题的选项"]').element.value).toBe("S/M");
    await wrapper.get("#form-editor").trigger("submit");
    await flushPromises();
    expect(writes()[0]).toMatchObject({
      method: "PUT",
      path: "/api/forms/%23AB12CD",
      body: { questions: ITEM.questions },
    });
  });

  it("查看内容按题目分列；完整导出和不含个人信息的导出是两个链接", async () => {
    const { wrapper, click } = await mountPage();
    await click("查看内容");
    expect(wrapper.findAll(".submissions th").map((cell) => cell.text())).toEqual([
      "填写人",
      "尺码",
      "备注",
      "时间",
    ]);
    expect(wrapper.get(".submissions tbody").text()).toContain("10001");
    expect(wrapper.findAll("a").map((link) => link.attributes("href"))).toEqual([
      "/api/forms/%23AB12CD/export.csv",
      "/api/forms/%23AB12CD/export.csv?full=1",
    ]);
  });

  it.each([
    ["发送到群", "确认发送", "POST", "/api/forms/%23AB12CD/send"],
    ["删除", "确认删除", "DELETE", "/api/forms/%23AB12CD"],
  ])("%s要确认后才发请求", async (label, confirm, method, path) => {
    const { click } = await mountPage();
    await click(label);
    expect(writes()).toHaveLength(0);
    await click(confirm);
    expect(writes()).toMatchObject([{ method, path }]);
  });
});
