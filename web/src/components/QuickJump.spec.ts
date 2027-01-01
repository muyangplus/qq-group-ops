import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

import QuickJump, { type JumpTarget } from "@/components/QuickJump.vue";

const TARGETS: JumpTarget[] = [
  { icon: "punish", label: "处罚", group: "成员", to: { name: "punishments" }, words: "禁言 解除" },
  { icon: "rules", label: "群规则", group: "群运营", to: { name: "rules" }, words: "关键词" },
];

describe("快速跳转", () => {
  let wrapper: VueWrapper;
  afterEach(() => wrapper.unmount());

  async function open(): Promise<Router> {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: ["home", "punishments", "rules", "people"].map((name) => ({
        path: name === "home" ? "/" : `/${name}`,
        name,
        component: { template: "<div />" },
      })),
    });
    await router.push("/");
    wrapper = mount(QuickJump, {
      props: { targets: TARGETS },
      global: { plugins: [router] },
      attachTo: document.body,
    });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
    return router;
  }
  const dialog = (): HTMLDialogElement => document.querySelector("dialog.jump")!;
  const labels = (): string[] =>
    [...dialog().querySelectorAll("li")].map((row) => row.children[1]!.textContent!);

  async function type(text: string): Promise<void> {
    const input = dialog().querySelector("input")!;
    input.value = text;
    input.dispatchEvent(new Event("input"));
    await flushPromises();
  }
  async function press(key: string): Promise<void> {
    dialog().querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", { key }));
    await flushPromises();
  }

  it("Ctrl K 打开；写别的叫法也找得到，回车就过去", async () => {
    const router = await open();
    expect(dialog().open).toBe(true);
    await type("禁言");
    expect(labels()).toEqual(["处罚", "查询成员「禁言」"]);
    await press("Enter");
    expect(router.currentRoute.value.name).toBe("punishments");
    expect(dialog().open).toBe(false);
  });

  it("写 QQ号：成员查询排第一", async () => {
    const router = await open();
    await type("10001");
    expect(labels()).toEqual(["查询成员「10001」"]);
    await press("Enter");
    expect(router.currentRoute.value.fullPath).toBe("/people?q=10001");
  });

  it("上下键能绕回来", async () => {
    const router = await open();
    await press("ArrowUp");
    await press("Enter");
    expect(router.currentRoute.value.name).toBe("rules");
  });
});
