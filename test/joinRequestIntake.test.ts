import { beforeEach, describe, expect, it } from "vitest";

import { createRuntime } from "../src/app/runtime.js";
import type { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { loadSettings } from "../src/kernel/config.js";
import { JoinRequestStatus } from "../src/kernel/enums.js";

/** 对账补进来的申请与实时申请走同一套规则。 */
describe("对账补进来的入群申请", () => {
  let runtime: ReturnType<typeof createRuntime>;
  let api: FakeQQOfficialAPI;

  beforeEach(() => {
    runtime = createRuntime(loadSettings({ ADMIN_USER_IDS: "boss" }));
    api = runtime.api as FakeQQOfficialAPI;
    runtime.notifications.subscribe("boss", "g1");
  });

  it("群开了自动通过：直接通过，不打扰审核员", async () => {
    runtime.configStore.setOverride({ groupId: "g1", autoApproveJoin: true });
    api.addJoinRequest("g1", "u1", "想加入", "r1");

    await expect(runtime.joinSync.syncGroup("g1")).resolves.toEqual([]);

    expect(runtime.joinAudit.get("r1").status).toBe(JoinRequestStatus.Approved);
    expect(api.sentPrivateMessages).toEqual([]);
  });

  it("群是人工审核：留在待审批并推送一次", async () => {
    api.addJoinRequest("g1", "u1", "想加入", "r1");

    await expect(runtime.joinSync.syncGroup("g1")).resolves.toHaveLength(1);

    expect(api.joinRequestReviews).toEqual([]);
    expect(api.sentPrivateMessages).toHaveLength(1);
  });

  it("答错自动拒绝：有回答照常拒绝，列表没给回答则转人工", async () => {
    runtime.configStore.setOverride({
      groupId: "g1",
      joinDecision: "reject_on_mismatch",
      joinAnswerPattern: "暗号",
    });
    api.addJoinRequest("g1", "u1", "不知道", "wrong");
    api.addJoinRequest("g1", "u2", "", "unknown");

    const pending = await runtime.joinSync.syncGroup("g1");

    expect(runtime.joinAudit.get("wrong").status).toBe(
      JoinRequestStatus.Rejected,
    );
    expect(pending.map((request) => request.requestId)).toEqual(["unknown"]);
    expect(api.sentPrivateMessages).toHaveLength(1);
  });

  it("被邀请进群的没有回答：转人工，不按答错拒绝", async () => {
    runtime.configStore.setOverride({
      groupId: "g1",
      joinDecision: "reject_on_mismatch",
      joinAnswerPattern: "暗号",
    });
    const request = { type: "join_request", groupId: "g1", reason: "" } as const;

    await runtime.router.handle({
      ...request,
      userId: "u1",
      requestId: "invited",
      applySource: "invited",
    });
    await runtime.router.handle({
      ...request,
      userId: "u2",
      requestId: "self",
      applySource: "self_apply",
    });

    expect(runtime.joinAudit.get("invited").status).toBe(JoinRequestStatus.Pending);
    expect(runtime.joinAudit.get("self").status).toBe(JoinRequestStatus.Rejected);
  });

  it("黑名单里的人：没有回答也直接拒绝", async () => {
    await runtime.blacklist.add({
      scope: "group",
      groupId: "g1",
      userId: "u1",
      reason: "",
      actorId: "boss",
    });
    api.addJoinRequest("g1", "u1", "", "r1");

    await runtime.joinSync.syncGroup("g1");

    expect(runtime.joinAudit.get("r1").status).toBe(JoinRequestStatus.Rejected);
  });
});
