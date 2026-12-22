import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSessionStore } from "@/stores/session";
import { stubFetch, type FetchReply, type FetchStub, type StubbedCall } from "@/test/fetch";
import PendingView from "@/views/PendingView.vue";

function item(id: string, groupId = "g1"): Record<string, unknown> {
  return {
    requestId: id,
    groupId,
    userId: `u-${id}`,
    reason: `理由 ${id}`,
    createdAt: "2026-12-22T00:00:00.000Z",
    group: { kind: "group", officialId: groupId, label: "50001" },
    applicant: { kind: "user", officialId: `u-${id}`, label: `申请人${id}` },
    request: { kind: "join_request", officialId: id, label: `#${id}` },
  };
}

let fetch: FetchStub;

async function mountPage(post: (call: StubbedCall) => FetchReply) {
  // g2 只有审核员：看得到、处理不了
  let pending = [item("r1"), item("r2"), item("r3"), item("r4", "g2")];
  fetch = stubFetch((call) => {
    if (call.method !== "POST") {
      return { body: { items: pending, total: pending.length } };
    }
    const reply = post(call);
    if ((reply.status ?? 200) < 300) {
      pending = pending.filter((row) => !call.path.includes(`/${String(row["requestId"])}/`));
    }
    return reply;
  });
  const wrapper = mount(PendingView);
  await flushPromises();
  return {
    wrapper,
    posts: () => fetch.calls.filter((call) => call.method === "POST"),
    click: async (label: string) => {
      await wrapper
        .findAll("button")
        .find((button) => button.text() === label)!
        .trigger("click");
      await flushPromises();
    },
    pickAll: () => wrapper.get(".picks input").trigger("change"),
  };
}

describe("PendingView 批量处理", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useSessionStore().identity = {
      userId: "boss",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      permissions: {
        platformLevel: 0,
        groups: [
          { groupId: "g1", level: 130 },
          { groupId: "g2", level: 120 },
        ],
      },
    } as never;
  });
  afterEach(() => {
    vi.useRealTimers();
    fetch.restore();
  });

  it("全选只选自己能处理的；确认前不提交，确认后逐条提交，一条失败不影响后面", async () => {
    const page = await mountPage((call) =>
      call.path.includes("/r2/")
        ? { status: 424, body: { error: "qq_rejected", message: "机器人不是管理员" } }
        : { body: { ok: true, message: "已通过" } },
    );
    await page.pickAll();
    expect(page.wrapper.get(".picks").text()).toContain("通过 3 条");
    await page.click("通过 3 条");
    expect(page.posts()).toEqual([]);

    await page.click("确认通过 3 条");
    expect(page.posts().map((call) => call.path)).toEqual([
      "/api/pending/r1/approve",
      "/api/pending/r2/approve",
      "/api/pending/r3/approve",
    ]);
    const dialog = page.wrapper.get("dialog[open]").text();
    expect(dialog).toContain("已通过 2 条，1 条没成功");
    expect(dialog).toContain("机器人不是管理员");

    await page.click("知道了");
    // 没成功的留在列表里，并且还勾着
    expect(page.wrapper.findAll(".request")).toHaveLength(2);
    expect(page.wrapper.text()).toContain("申请人r2");
  });

  it("批量拒绝：同一条理由发给每个人", async () => {
    const page = await mountPage(() => ({ body: { ok: true, message: "已拒绝" } }));
    const boxes = page.wrapper.findAll(".request .pick input");
    expect(boxes.map((box) => box.attributes("disabled") !== undefined)).toEqual([
      false,
      false,
      false,
      true,
    ]);
    await boxes[0]!.trigger("change");
    await boxes[2]!.trigger("change");
    await page.click("拒绝 2 条");
    await page.wrapper.get("#batch-reject-reason").setValue("请写明班级");
    await page.click("确认拒绝 2 条");
    expect(page.posts().map((call) => [call.path, call.body])).toEqual([
      ["/api/pending/r1/reject", { reason: "请写明班级" }],
      ["/api/pending/r3/reject", { reason: "请写明班级" }],
    ]);
  });

  it("后台限流：等一会儿自动重发同一条", async () => {
    vi.useFakeTimers();
    let blocked = true;
    const page = await mountPage(() => {
      if (blocked) {
        blocked = false;
        return { status: 429, body: { error: "rate_limited", message: "请求过于频繁" } };
      }
      return { body: { ok: true, message: "已通过" } };
    });
    await page.pickAll();
    await page.click("通过 3 条");
    await page.click("确认通过 3 条");
    expect(page.wrapper.get("dialog[open]").text()).toContain("自动继续");
    await vi.advanceTimersByTimeAsync(5_000);
    await flushPromises();
    expect(page.posts().map((call) => call.path.split("/")[3])).toEqual(["r1", "r1", "r2", "r3"]);
    expect(page.wrapper.get("dialog[open]").text()).toContain("已通过 3 条");
  });

  it("离开过本群的申请人有提示，分不清原因时如实说明", async () => {
    fetch = stubFetch(() => ({
      body: {
        items: [
          { ...item("r1"), left: { at: "2026-12-01T00:00:00.000Z", byBot: false } },
          { ...item("r2"), left: { at: "2026-12-01T00:00:00.000Z", byBot: true } },
          item("r3"),
        ],
        total: 3,
      },
    }));
    const wrapper = mount(PendingView);
    await flushPromises();
    const badges = wrapper.findAll(".badge.warning");
    expect(badges.map((badge) => badge.text().split("（")[0])).toEqual([
      "曾离开本群",
      "曾被机器人移出",
    ]);
    expect(badges[0]?.attributes("title")).toContain("QQ 不说明");
  });

  it("登录失效时停下，剩下的标为没处理", async () => {
    const page = await mountPage(() => ({
      status: 401,
      body: { error: "unauthorized", message: "请重新登录" },
    }));
    await page.pickAll();
    await page.click("通过 3 条");
    await page.click("确认通过 3 条");
    expect(page.posts()).toHaveLength(1);
    expect(page.wrapper.get("dialog[open]").text()).toContain("2 条没处理");
  });
});
