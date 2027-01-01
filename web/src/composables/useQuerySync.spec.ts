import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, ref, type Ref } from "vue";
import { createMemoryHistory, createRouter, RouterView, type Router } from "vue-router";
import { describe, expect, it, vi, type Mock } from "vitest";

import { useQuerySync } from "@/composables/useQuerySync";

/** 筛选写进地址：返回、刷新、再点一次菜单都要对得上。 */
interface Page {
  router: Router;
  group: Ref<string>;
  status: Ref<string>;
  page: Ref<number>;
  reload: Mock<() => void>;
}

async function open(path: string): Promise<Page> {
  const state = {} as Omit<Page, "router">;
  const List = defineComponent({
    setup() {
      state.group = ref("");
      state.status = ref("pending");
      state.page = ref(1);
      state.reload = vi.fn<() => void>();
      useQuerySync(
        { group: state.group, status: state.status, page: state.page },
        { reload: state.reload, allowed: { group: ["g1", "g2"] } },
      );
      return () => null;
    },
  });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/list", component: List },
      { path: "/person", component: { template: "<p />" } },
    ],
  });
  await router.push(path);
  mount(RouterView, { global: { plugins: [router] } });
  await flushPromises();
  return {
    router,
    get group() { return state.group; },
    get status() { return state.status; },
    get page() { return state.page; },
    get reload() { return state.reload; },
  };
}

describe("useQuerySync", () => {
  it("已修改筛选就写进地址，只写和默认不同的；自定义的不会再拉一次", async () => {
    const view = await open("/list");
    view.group.value = "g2";
    view.page.value = 3;
    await flushPromises();
    expect(view.router.currentRoute.value.fullPath).toBe("/list?group=g2&page=3");

    view.page.value = 1;
    view.status.value = "";
    await flushPromises();
    // 「全部」是空串，和默认的「待处理」不同，也要写
    expect(view.router.currentRoute.value.query).toEqual({ group: "g2", status: "" });
    expect(view.reload).not.toHaveBeenCalled();
  });

  it("点进一个人再返回：还是刚才的筛选和页码", async () => {
    const view = await open("/list");
    view.status.value = "done";
    view.page.value = 2;
    await flushPromises();
    await view.router.push("/person");
    view.router.back();
    await flushPromises();
    await vi.waitFor(() => expect(view.router.currentRoute.value.path).toBe("/list"));
    await flushPromises();
    expect([view.status.value, view.page.value]).toEqual(["done", 2]);
  });

  it("在本页再点一次菜单：筛选回到默认并重新拉取，选的群留着", async () => {
    const view = await open("/list?group=g1&status=done&page=4");
    expect([view.group.value, view.status.value, view.page.value]).toEqual(["g1", "done", 4]);

    await view.router.push("/list");
    await flushPromises();
    expect([view.group.value, view.status.value, view.page.value]).toEqual(["g1", "pending", 1]);
    expect(view.reload).toHaveBeenCalledTimes(1);
  });

  it("地址里写了无法查看的群或不像页码的数：当作未填写", async () => {
    const view = await open("/list?group=other&page=-2");
    expect([view.group.value, view.page.value]).toEqual(["", 1]);
  });
});
