import { describe, expect, it } from "vitest";

import { createAdminApiBackend, type AdminApiBackend } from "../src/adminApi/backend.js";
import type { AdminApiPeopleAccess } from "../src/adminApi/contract/index.js";
import { createAdminApiEntities } from "../src/adminApi/entityRef.js";
import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { AuditStatus } from "../src/kernel/enums.js";
import { ActivityService } from "../src/modules/activity/activity.js";
import { ActivityExportService } from "../src/modules/activity/activityExport.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { BlacklistService } from "../src/modules/blacklist/blacklist.js";
import { JoinApprovalService } from "../src/modules/join/joinApproval.js";
import { JoinAuditService } from "../src/modules/join/joinAudit.js";
import { PermissionService } from "../src/modules/permissions/permissions.js";
import { DEFAULT_GROUP_ID, GroupConfigStore } from "../src/modules/rules/groupConfig.js";
import { AppealService } from "../src/modules/sanctions/appeals.js";
import { PunishmentService } from "../src/modules/sanctions/punishments.js";

/**
 * 查人（`/api/people`）：一个人散在各处的记录凑到一起。
 *
 * 最要紧的是范围：只看得到自己够格的群，别群有没有这个人也不能透露。
 */
const BOSS: AdminApiPeopleAccess = { platform: true, canSee: () => true };
const only = (group: string): AdminApiPeopleAccess => ({
  platform: false,
  canSee: (groupId) => groupId === group,
});

async function setup(): Promise<AdminApiBackend> {
  const api = new FakeQQOfficialAPI();
  const auditLog = new AuditLogStore();
  const joinAudit = new JoinAuditService(auditLog);
  const configStore = new GroupConfigStore({ groupId: DEFAULT_GROUP_ID });
  const blacklist = new BlacklistService(api, { auditLog });
  const punishments = new PunishmentService(api, blacklist, { auditLog });
  const appeals = new AppealService();

  const punish = (groupId: string, userId: string) =>
    punishments.create({
      groupId,
      userId,
      actorId: "mod",
      source: "manual",
      ruleReason: "广告",
      messageId: "m1",
      messageExcerpt: "加群发广告",
      actions: {
        recalled: false,
        muted: true,
        muteDurationSeconds: 600,
        kicked: false,
        blacklist: undefined,
      },
    });
  const inG1 = await punish("g1", "u1");
  await punish("g2", "u1");
  await punish("g2", "u2");
  await appeals.submit({ punishment: inG1, userId: "u1", reason: "手滑" });
  await blacklist.add({ scope: "global", userId: "u3", actorId: "boss", source: "manual" });
  joinAudit.submit("g1", "u4", "计科2301", "r4");
  auditLog.append({
    recordId: "x1",
    groupId: "g1",
    actorId: "mod",
    action: "note",
    status: AuditStatus.Executed,
    reason: "",
    targetUserId: "u1",
    createdAt: new Date(),
  });

  return createAdminApiBackend({
    permissions: new PermissionService({ superAdminIds: new Set(["boss"]) }),
    auditLog,
    joinAudit,
    joinApproval: new JoinApprovalService(api, joinAudit, configStore),
    configStore,
    activity: new ActivityService(),
    activityExport: new ActivityExportService({ profiles: { get: () => undefined } }),
    entities: createAdminApiEntities({
      qqOf: (userId) => ({ u1: "10001", u2: "10002" })[userId],
      nicknameOf: (userId) => ({ u1: "Kevin", u2: "Kevin2", u4: "柠檬" })[userId],
      shortCodeOf: (_kind, id) => ({ u3: "AB12" })[id],
    }),
    punishments,
    blacklist,
    appeals,
  });
}

describe("查人", () => {
  it("号码、昵称、短码都能找；完全一样的排在前面", async () => {
    const backend = await setup();
    const find = async (query: string, access = BOSS) =>
      (await backend.people!(query, access)).map((match) => match.userId);

    expect(await find("10001")).toEqual(["u1"]);
    expect(await find("kevin")).toEqual(["u1", "u2"]);
    expect(await find("柠")).toEqual(["u4"]);
    expect(await find("#ab12")).toEqual(["u3"]);
    expect(await find("ab12")).toEqual(["u3"]);
    expect(await find("没有这个人")).toEqual([]);
    expect(await find("#")).toEqual([]);

    const [match] = await backend.people!("10001", BOSS);
    expect(match).toMatchObject({
      punishments: 2,
      activePunishments: 2,
      appeals: 1,
      pending: 0,
      blacklisted: false,
    });
  });

  it("只看得到自己够格的群：数量、人、全局黑名单都不外露", async () => {
    const backend = await setup();
    expect(await backend.people!("kevin", only("g1"))).toEqual([
      expect.objectContaining({ userId: "u1", punishments: 1 }),
    ]);
    expect(await backend.people!("#AB12", only("g1"))).toEqual([]);

    const view = await backend.person!("u1", only("g2"));
    expect(view.punishments.map((item) => item.groupId)).toEqual(["g2"]);
    expect(view.appeals).toEqual([]);
    expect(view.globalBlacklistVisible).toBe(false);
    // 看不到记录的人：不能拿 id 换出 QQ号和昵称
    await expect(backend.person!("u2", only("g1"))).rejects.toMatchObject({ statusCode: 404 });
    await expect(backend.person!("u3", only("g1"))).rejects.toMatchObject({ statusCode: 404 });
  });

  it("个人页给出各类记录；申诉带上当时的处罚，方便对照", async () => {
    const backend = await setup();
    const view = await backend.person!("u1", BOSS);
    expect(view.user).toMatchObject({ label: "10001", nickname: "Kevin" });
    expect(view.punishments).toHaveLength(2);
    expect(view.appeals[0]?.punishment).toMatchObject({
      actions: "禁言 600 秒",
      ruleReason: "广告",
      messageExcerpt: "加群发广告",
      status: "active",
    });
    expect(view.auditTotal).toBe(view.audit.length);
    expect(view.audit.map((record) => record.recordId)).toContain("x1");

    expect((await backend.person!("u3", BOSS)).blacklist).toHaveLength(1);
    expect((await backend.person!("u4", BOSS)).pending).toHaveLength(1);
  });
});
