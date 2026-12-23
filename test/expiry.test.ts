import { afterEach, describe, expect, it } from "vitest";

import { removeExpiredPermissions } from "../src/app/boot/permissionExpiry.js";
import { migrate } from "../src/infra/db/migrate.js";
import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { PermissionLevel } from "../src/kernel/enums.js";
import { isExpiryDays, parseDaysToken } from "../src/kernel/expiry.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { BlacklistService } from "../src/modules/blacklist/blacklist.js";
import { SqlBlacklistRepository } from "../src/modules/blacklist/blacklistRepository.js";
import { SqlPermissionRepository } from "../src/modules/permissions/permissionRepository.js";
import { PermissionService } from "../src/modules/permissions/permissions.js";
import {
  blacklist as commandBlacklist,
  permissions as commandPermissions,
  service,
} from "./helpers/commandHarness.js";
import { TEST_DATABASES, type TestDatabase } from "./helpers/testDatabases.js";

/** 黑名单与权限可到期（ADR-0103）。 */

const DAY = 24 * 60 * 60 * 1000;
const START = new Date("2026-12-23T00:00:00Z");

function clock() {
  let at = START.getTime();
  return {
    now: () => new Date(at),
    advance: (ms: number) => {
      at += ms;
    },
    in: (days: number) => new Date(at + days * DAY),
  };
}

describe("天数写法", () => {
  it("认「30天」「30d」，其余不当天数", () => {
    expect(parseDaysToken("30天")).toBe(30);
    expect(parseDaysToken("7D")).toBe(7);
    expect(parseDaysToken("30")).toBeUndefined();
    expect(parseDaysToken("30天前发广告")).toBeUndefined();
    expect(parseDaysToken(undefined)).toBeUndefined();
  });

  it("范围是 1 到 3650 的整数", () => {
    expect([1, 3650].every(isExpiryDays)).toBe(true);
    expect([0, -1, 1.5, 3651, "30", null].some(isExpiryDays)).toBe(false);
  });
});

describe("黑名单到期", () => {
  function setup() {
    const time = clock();
    const api = new FakeQQOfficialAPI();
    const auditLog = new AuditLogStore();
    const blacklist = new BlacklistService(api, { auditLog, now: time.now });
    const ban = (expiresAt?: Date) =>
      blacklist.add({ scope: "group", groupId: "g1", userId: "u1", actorId: "mod", expiresAt });
    return { time, api, auditLog, blacklist, ban };
  }

  it("一到点就不再拦人，不等清理任务；清理时解除 QQ 官方拉黑并写审计", async () => {
    const { time, api, auditLog, blacklist, ban } = setup();
    const added = await ban(time.in(30));
    expect(added.detail).toContain("到期");

    time.advance(30 * DAY - 1);
    expect(await blacklist.liftExpired()).toBe(0);
    expect(blacklist.has("g1", "u1")).toBe(true);

    time.advance(1);
    expect(blacklist.has("g1", "u1")).toBe(false);
    expect(blacklist.hitFor("g1", "u1")).toBeUndefined();
    expect(blacklist.entriesForGroup("g1")).toEqual([]);

    expect(await blacklist.liftExpired()).toBe(1);
    expect(api.blacklistOperations.at(-1)).toEqual(["g1", "u1", "del"]);
    expect(auditLog.all().at(-1)).toMatchObject({
      action: "blacklist:expire:group",
      actorId: "system:expired",
      targetUserId: "u1",
      status: "executed",
    });
    expect(await blacklist.liftExpired()).toBe(0);
  });

  it("不填到期就是永久；重新拉黑以最后一次为准", async () => {
    const { time, blacklist, ban } = setup();
    await ban(time.in(1));
    await ban();
    time.advance(5000 * DAY);
    expect(await blacklist.liftExpired()).toBe(0);
    expect(blacklist.has("g1", "u1")).toBe(true);
  });

  it("官方解除失败：重试三轮后放弃，审计写明 QQ 那边可能还拦着", async () => {
    const { time, api, auditLog, blacklist, ban } = setup();
    await ban(time.in(1));
    time.advance(DAY);
    let calls = 0;
    api.updateMemberBlacklist = async () => {
      calls += 1;
      throw new Error("接口失败");
    };
    expect(await blacklist.liftExpired()).toBe(0);
    expect(await blacklist.liftExpired()).toBe(0);
    expect(await blacklist.liftExpired()).toBe(1);
    expect(calls).toBe(3);
    expect(auditLog.all().at(-1)).toMatchObject({
      action: "blacklist:expire:group",
      status: "rejected",
      reason: expect.stringContaining("没有解除成功"),
    });
  });

  it("等 QQ 回应时又被重新拉黑：保留新的拉黑", async () => {
    const { time, api, blacklist, ban } = setup();
    await ban(time.in(1));
    time.advance(DAY);
    const original = api.updateMemberBlacklist.bind(api);
    let isFirst = true;
    api.updateMemberBlacklist = async (groupId, userId, add) => {
      if (isFirst) {
        isFirst = false;
        await ban(time.in(7));
      }
      return original(groupId, userId, add);
    };
    expect(await blacklist.liftExpired()).toBe(0);
    expect(blacklist.has("g1", "u1")).toBe(true);
    // 迟到的「解除」盖掉了新的拉黑，所以最后要补一次
    expect(api.blacklistOperations.at(-1)).toEqual(["g1", "u1", "add"]);
  });
});

describe("权限到期", () => {
  it("一到点就没权限；清理时逐条写审计", () => {
    const time = clock();
    const auditLog = new AuditLogStore();
    const permissions = new PermissionService({}, undefined, undefined, time.now);
    permissions.grantModerator("g1", "u1", time.in(7));
    permissions.grantGroupAdmin("g1", "u2");
    expect(permissions.levelFor("u1", "g1")).toBe(PermissionLevel.Moderator);

    time.advance(7 * DAY);
    expect(permissions.levelFor("u1", "g1")).toBe(PermissionLevel.Member);
    expect(permissions.meetsAnywhere("u1", PermissionLevel.Moderator)).toBe(false);
    expect(permissions.listModerators("g1")).toEqual([]);
    expect(permissions.listModeratedGroups("u1")).toEqual([]);

    expect(removeExpiredPermissions(permissions, auditLog)).toBe(1);
    expect(auditLog.all()).toEqual([
      expect.objectContaining({
        action: "permission:expire",
        groupId: "g1",
        targetUserId: "u1",
        reason: "审核员到期自动撤销",
      }),
    ]);
    expect(removeExpiredPermissions(permissions, auditLog)).toBe(0);
    expect(permissions.levelFor("u2", "g1")).toBe(PermissionLevel.GroupAdmin);
  });

  it("高的角色到期后，还在的低角色继续有效", () => {
    const time = clock();
    const permissions = new PermissionService({}, undefined, undefined, time.now);
    permissions.grantModerator("g1", "u1");
    permissions.grantGroupAdmin("g1", "u1", time.in(1));
    time.advance(DAY);
    expect(permissions.levelFor("u1", "g1")).toBe(PermissionLevel.Moderator);
  });
});

describe("指令里写天数", () => {
  it("/blacklist add <用户> 30天 <原因>", async () => {
    const result = await service.handle("g1", "mod", "/blacklist add u3 30天 发广告");
    expect(result.ok).toBe(true);
    expect(result.text).toContain("到期");
    const entry = commandBlacklist.hitFor("g1", "u3");
    expect(entry?.reason).toBe("发广告");
    expect(entry?.expiresAt!.getTime()! - Date.now()).toBeGreaterThan(29 * DAY);

    const bad = await service.handle("g1", "mod", "/blacklist add u4 0天 发广告");
    expect(bad.ok).toBe(false);
    expect(commandBlacklist.hitFor("g1", "u4")).toBeUndefined();
  });

  it("/perm grant mod <用户> 30天；写错时不授予", async () => {
    const granted = await service.handle("g1", "root", "/perm grant mod u3 30天");
    expect(granted.ok).toBe(true);
    expect(granted.text).toMatch(/10005（.+ 到期）/u);
    expect(commandPermissions.expiryOf("moderator", "g1", "u3")).toBeDefined();

    const vague = await service.handle("g1", "root", "/perm grant mod u4 一个月");
    expect(vague.ok).toBe(false);
    expect(commandPermissions.listModerators("g1")).not.toContain("u4");
  });

  it("私信里带群号也行；全局超管不能设到期", async () => {
    const granted = await service.handle(undefined, "root", "/perm grant mod 654321 u3 7天");
    expect(granted.ok).toBe(true);
    expect(commandPermissions.expiryOf("moderator", "g1", "u3")).toBeDefined();

    const superGrant = await service.handle("g1", "root", "/perm grant super u4 7天");
    expect(superGrant.ok).toBe(false);
    expect(commandPermissions.isSuperAdmin("u4")).toBe(false);
  });
});

describe.each(TEST_DATABASES)("存取：$name", ({ create }) => {
  let db: TestDatabase | undefined;
  afterEach(async () => {
    await db?.cleanup();
    db = undefined;
  });

  it("到期时间存得进取得出，重复授予会改", async () => {
    db = await create();
    const expiresAt = new Date("2027-01-22T01:30:00Z");
    const blacklist = new SqlBlacklistRepository(db.queryable);
    const entry = {
      scope: "group" as const,
      groupId: "g1",
      userId: "u1",
      reason: "",
      actorId: "mod",
      source: "manual",
      createdAt: START,
    };
    await blacklist.save({ ...entry, expiresAt });
    expect((await blacklist.findAll())[0]?.expiresAt).toEqual(expiresAt);
    await blacklist.save(entry);
    expect((await blacklist.findAll())[0]?.expiresAt).toBeUndefined();

    const permissions = new SqlPermissionRepository(db.queryable);
    const grant = { scope: "moderator" as const, groupId: "g1", userId: "u1" };
    await permissions.save(grant);
    expect((await permissions.findAll())[0]?.expiresAt).toBeUndefined();
    await permissions.save({ ...grant, expiresAt });
    expect((await permissions.findAll())[0]?.expiresAt).toEqual(expiresAt);
  });
});

it("旧库升级：补上到期列，老的黑名单和权限都是永久", async () => {
  const db = await TEST_DATABASES[0]!.create();
  try {
    await db.queryable.query("DROP TABLE blacklist_entries");
    await db.queryable.query("DROP TABLE permission_grants");
    await db.queryable.query(`CREATE TABLE blacklist_entries (
      scope TEXT NOT NULL, group_id TEXT NOT NULL DEFAULT '', user_id TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '', actor_id TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'manual', created_at TIMESTAMPTZ NOT NULL,
      PRIMARY KEY (scope, group_id, user_id))`);
    await db.queryable.query(`CREATE TABLE permission_grants (
      scope TEXT NOT NULL, group_id TEXT NOT NULL DEFAULT '', user_id TEXT NOT NULL,
      granted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (scope, group_id, user_id))`);
    await db.queryable.query(
      "INSERT INTO blacklist_entries (scope, group_id, user_id, actor_id, created_at) VALUES ('group', 'g1', 'u1', 'mod', '2026-01-01T00:00:00.000Z')",
    );
    await db.queryable.query(
      "INSERT INTO permission_grants (scope, group_id, user_id) VALUES ('moderator', 'g1', 'u2')",
    );

    expect((await migrate(db.queryable)).issues).toEqual([]);
    expect((await migrate(db.queryable)).issues).toEqual([]);

    expect(await new SqlBlacklistRepository(db.queryable).findAll()).toEqual([
      expect.objectContaining({ userId: "u1", expiresAt: undefined }),
    ]);
    expect(await new SqlPermissionRepository(db.queryable).findAll()).toEqual([
      { scope: "moderator", groupId: "g1", userId: "u2", expiresAt: undefined },
    ]);
  } finally {
    await db.cleanup();
  }
});
