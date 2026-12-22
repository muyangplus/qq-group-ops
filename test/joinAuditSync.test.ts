import { describe, expect, it, beforeEach, vi } from "vitest";

import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { JoinAuditService } from "../src/modules/join/joinAudit.js";
import { JoinRequestSyncService } from "../src/modules/join/joinAuditSync.js";

describe("JoinRequestSyncService", () => {
  let api: FakeQQOfficialAPI;
  let joinAudit: JoinAuditService;
  let service: JoinRequestSyncService;

  beforeEach(() => {
    api = new FakeQQOfficialAPI();
    joinAudit = new JoinAuditService(new AuditLogStore());
    service = new JoinRequestSyncService(api, joinAudit, { minIntervalMs: 0 });
  });

  it("imports pending requests", async () => {
    api.addJoinRequest("g1", "u1", "想加入", "r1");
    api.addJoinRequest("g1", "u2", "活动报名", "r2");
    api.addJoinRequest("g2", "u3", "其他群", "r3");

    const pending = await service.syncGroup("g1");

    expect(pending.map((request) => request.requestId)).toEqual(["r1", "r2"]);
  });

  it("is idempotent", async () => {
    api.addJoinRequest("g1", "u1", "想加入", "r1");
    await service.syncGroup("g1");
    await service.syncGroup("g1");
    expect(joinAudit.pending("g1")).toHaveLength(1);
  });

  it("skips invalid entries", async () => {
    api.joinRequests.set("bad", { request_id: "bad", group_id: "g1" });
    expect(await service.syncGroup("g1")).toEqual([]);
  });

  it("parses official join request fields", async () => {
    api.joinRequests.set("official", {
      group_id: "g1",
      join_request_id: "r9",
      member_openid: "m9",
      verify_info: { verify_message: "我想加入" },
    });

    const pending = await service.syncGroup("g1");

    expect(pending).toEqual([
      expect.objectContaining({
        requestId: "r9",
        userId: "m9",
        reason: "我想加入",
      }),
    ]);
  });

  it("throttles repeated syncs of the same group", async () => {
    let now = 1_000;
    const throttled = new JoinRequestSyncService(api, joinAudit, {
      minIntervalMs: 30_000,
      clock: () => now,
    });

    await throttled.syncGroup("g1");
    await expect(throttled.syncGroup("g1")).rejects.toThrow(/过于频繁/u);
    expect(throttled.cooldownMs("g1")).toBe(30_000);

    now += 30_000;
    expect(throttled.cooldownMs("g1")).toBe(0);
    await expect(throttled.syncGroup("g1")).resolves.toEqual([]);
  });

  it("问答方式的申请也能取到回答，并把新发现的申请交给推送", async () => {
    const found: unknown[] = [];
    const announcing = new JoinRequestSyncService(api, joinAudit, {
      minIntervalMs: 0,
      onDiscovered: async (item) => {
        found.push(item);
      },
    });
    joinAudit.submit("g1", "u1", "事件里已经收到", "r1");
    api.addJoinRequest("g1", "u1", "事件里已经收到", "r1");
    api.joinRequests.set("official", {
      group_id: "g1",
      join_request_id: "r9",
      member_openid: "m9",
      username: "小明",
      verify_info: {
        method: "admin_review_qa",
        review_qa_list: [{ question: "班级+姓名", answer: "环工2214 小明" }],
      },
    });

    await announcing.syncGroup("g1");
    await announcing.syncGroup("g1");

    // 已经在本地的不再通知；同一条只通知一次
    expect(found).toEqual([
      {
        request: expect.objectContaining({
          requestId: "r9",
          reason: "环工2214 小明",
        }),
        applicantName: "小明",
        questions: ["班级+姓名"],
      },
    ]);
  });

  it("推送失败不影响同步结果", async () => {
    const failing = new JoinRequestSyncService(api, joinAudit, {
      minIntervalMs: 0,
      onDiscovered: async () => {
        throw new Error("push down");
      },
    });
    api.addJoinRequest("g1", "u1", "想加入", "r1");

    await expect(failing.syncGroup("g1")).resolves.toHaveLength(1);
  });

  it("官方列表没拉完时不对账，避免把还在排队的申请标成过期", async () => {
    vi.useFakeTimers();
    try {
      joinAudit.submit("g1", "u1", "想加入", "r1");
      vi.advanceTimersByTime(2 * 60 * 60 * 1_000);
      const list = vi
        .spyOn(api, "getJoinRequests")
        .mockImplementation(async (_groupId, options) => {
          options?.onTruncated?.();
          return [];
        });

      await expect(service.syncGroup("g1")).resolves.toHaveLength(1);

      list.mockResolvedValue([]);
      vi.advanceTimersByTime(1);
      await expect(service.syncGroup("g1")).resolves.toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
