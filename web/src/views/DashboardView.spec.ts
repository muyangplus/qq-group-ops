import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it } from "vitest";
import { createRouter, createWebHistory } from "vue-router";

import { useSessionStore } from "@/stores/session";
import { stubFetch } from "@/test/fetch";
import DashboardView from "@/views/DashboardView.vue";

/**
 * 工作台：登录账号与「能审批的群」都走展示口径 ——
 * 正文出 QQ号 / 群号，完整 openid / group_openid 收进「详情」。
 */
const USER_REF = {
  kind: "user" as const,
  officialId: "A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4",
  label: "10001",
  externalId: "10001",
};
const GROUP_REF = {
  kind: "group" as const,
  officialId: "Z9Y8X7W6V5U4T3S2R1Q0P9O8N7M6L5K4",
  label: "50001",
  externalId: "50001",
};

function mountView(): ReturnType<typeof mount> {
  setActivePinia(createPinia());
  const session = useSessionStore();
  session.identity = {
    userId: USER_REF.officialId,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    user: USER_REF,
    permissions: {
      platformLevel: 0,
      groups: [{ groupId: GROUP_REF.officialId, level: 130, group: GROUP_REF }],
    },
  };
  const router = createRouter({
    history: createWebHistory(),
    routes: ["dashboard", "pending", "appeals", "activities", "reports", "status"].map((name) => ({
      path: `/${name}`,
      name,
      component: { template: "<div />" },
    })),
  });
  return mount(DashboardView, { global: { plugins: [router] } });
}

describe("DashboardView 展示口径", () => {
  it("登录账号显示 QQ号，长 openid 只在「详情」里", () => {
    const wrapper = mountView();

    const account = wrapper
      .findAll("dd")
      .find((cell) => cell.text().includes("10001"));
    expect(account, "找不到登录账号那一行").toBeDefined();
    expect(account!.text()).toContain("详情");
    expect(account!.find(".entity-details").text()).toContain(USER_REF.officialId);
    expect(account!.find(".entity-label").text()).toBe("10001");
  });

  it("「能审批的群」显示群号，长 group_openid 只在「详情」里", () => {
    const wrapper = mountView();

    const groups = wrapper.get(".groups");
    expect(groups.text()).toContain("50001");
    expect(groups.get(".entity-label").text()).toBe("50001");
    expect(groups.get(".entity-details").text()).toContain(GROUP_REF.officialId);
  });

  it("等着处理的申请和申诉直接列出来；一块拉不到不影响另一块", async () => {
    const fetch = stubFetch((call) => {
      if (call.path.startsWith("/api/pending")) {
        return {
          body: {
            total: 7,
            page: 1,
            pageSize: 5,
            items: [
              {
                requestId: "r1",
                userId: "u1",
                groupId: GROUP_REF.officialId,
                applicant: { kind: "user", officialId: "u1", label: "20002" },
                group: GROUP_REF,
                reason: "计科2301 张三",
                createdAt: new Date().toISOString(),
              },
            ],
          },
        };
      }
      if (call.path.startsWith("/api/appeals")) {
        return { status: 500, body: { error: "internal", message: "申诉读取失败" } };
      }
      return { body: { total: 0, page: 1, pageSize: 5, items: [] } };
    });
    const wrapper = mountView();
    await flushPromises();

    expect(wrapper.text()).toContain("20002");
    expect(wrapper.text()).toContain("计科2301 张三");
    expect(wrapper.get(".count").text()).toBe("7");
    expect(wrapper.get(".error").text()).toContain("申诉读取失败");
    // 不是平台超管：平台状态不请求
    expect(fetch.calls.some((call) => call.path === "/api/health")).toBe(false);
    fetch.restore();
  });
});
