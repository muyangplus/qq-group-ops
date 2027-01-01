import { describe, expect, it } from "vitest";

import { filterAuditRecords, type AuditFilters } from "../src/adminApi/auditFilters.js";
import { createAdminApiBackend, type AdminApiBackend } from "../src/adminApi/backend.js";
import { createAdminApiEntities } from "../src/adminApi/entityRef.js";
import { SqliteQueryable } from "../src/infra/db/sqliteQueryable.js";
import { openSqliteDatabase, SQLITE_MEMORY_PATH } from "../src/infra/db/sqliteDatabase.js";
import { migrate } from "../src/infra/db/migrate.js";
import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { AuditStatus, ModerationAction } from "../src/kernel/enums.js";
import { newIncomingMessage } from "../src/kernel/models.js";
import { ActivityService } from "../src/modules/activity/activity.js";
import { ActivityExportService } from "../src/modules/activity/activityExport.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { BlacklistService } from "../src/modules/blacklist/blacklist.js";
import { SqlIdentityBindingRepository } from "../src/modules/identity/identityBindingRepository.js";
import { JoinApprovalService } from "../src/modules/join/joinApproval.js";
import { JoinAuditService } from "../src/modules/join/joinAudit.js";
import { MessageJudge } from "../src/modules/moderation/messageVerdict.js";
import { RuleEngine } from "../src/modules/moderation/ruleEngine.js";
import type {
  NotificationDelivery,
  NotificationDeliveryRepository,
} from "../src/modules/notifications/notificationRepository.js";
import { NotificationService } from "../src/modules/notifications/notifications.js";
import { PermissionService } from "../src/modules/permissions/permissions.js";
import { GroupConfigStore } from "../src/modules/rules/groupConfig.js";
import { PunishmentService } from "../src/modules/sanctions/punishments.js";

/**
 * 列表端点的「先筛选、再只换算当前页」与内存索引。
 *
 * 关注点：快路径与完整列表的内容、顺序、条数必须一致。
 */

const BASE = Date.parse("2026-12-01T00:00:00.000Z");

function countingDeliveries(rows: NotificationDelivery[]) {
  const state = { reads: 0 };
  const repository: NotificationDeliveryRepository = {
    findAll: async () => {
      state.reads += 1;
      return [...rows];
    },
    save: async () => undefined,
    deleteOlderThan: async () => undefined,
  };
  return { state, repository };
}

function harness(deliveryRows: NotificationDelivery[] = []) {
  const api = new FakeQQOfficialAPI();
  const auditLog = new AuditLogStore();
  const joinAudit = new JoinAuditService(auditLog);
  const configStore = new GroupConfigStore();
  const permissions = new PermissionService({ superAdminIds: new Set(["boss"]) });
  const punishments = new PunishmentService(api, new BlacklistService(api));
  const { state, repository } = countingDeliveries(deliveryRows);
  const notifications = new NotificationService(api, permissions, {
    deliveries: repository,
  });
  const backend: AdminApiBackend = createAdminApiBackend({
    permissions,
    auditLog,
    joinAudit,
    joinApproval: new JoinApprovalService(api, joinAudit, configStore),
    configStore,
    activity: new ActivityService(),
    activityExport: new ActivityExportService({ profiles: { get: () => undefined } }),
    database: "memory",
    entities: createAdminApiEntities({
      qqOf: (userId) => ({ u1: "10001", u2: "10002" })[userId],
      shortCodeOf: (_kind, id) => (id === "u3" ? "ABC123" : undefined),
    }),
    punishments,
    notifications,
    notificationDeliveries: repository,
  });
  return { auditLog, punishments, notifications, backend, state };
}

describe("审计分页", () => {
  it("各种筛选下都与「完整列表再筛选切页」一致，同一时刻的保持写入顺序", async () => {
    const { auditLog, backend } = harness();
    for (let index = 0; index < 60; index += 1) {
      auditLog.append({
        recordId: `r${index}`,
        groupId: `g${index % 3}`,
        actorId: ["u1", "u2", "u3", "bot"][index % 4]!,
        ...(index % 5 === 0 ? {} : { targetUserId: `u${(index % 3) + 1}` }),
        action: index % 2 === 0 ? "a" : "b",
        status: AuditStatus.Executed,
        reason: "",
        // 每 4 条同一时刻，且整体不按时间先后写入
        createdAt: new Date(BASE + (Math.floor(index / 4) % 7) * 60_000),
      });
    }
    const all = await backend.audit();
    const cases: AuditFilters[] = [
      {},
      { group: "g1" },
      { actor: "10001" },
      { actor: "#abc123" },
      { actor: "bot", action: "b" },
      { target: "10002" },
      { target: "u3", group: "g0" },
      { status: "pending" },
      { from: new Date(BASE + 60_000), to: new Date(BASE + 180_000) },
    ];
    for (const filters of cases) {
      const expected = filterAuditRecords(all, filters);
      const slice = await backend.auditPage(filters, { offset: 5, limit: 10 });
      expect(slice.total).toBe(expected.length);
      expect(slice.items).toEqual(expected.slice(5, 15));
    }
  });
});

describe("处罚分页", () => {
  it("与完整列表的同一段一致，可按群与状态筛选", async () => {
    const { punishments, backend } = harness();
    for (let index = 0; index < 12; index += 1) {
      await punishments.create({
        groupId: `g${index % 2}`,
        userId: "u1",
        actions: {
          recalled: true,
          muted: false,
          muteDurationSeconds: 0,
          kicked: false,
          blacklist: "",
        },
      });
    }
    for (const options of [{}, { group: "g1" }, { group: "g1", status: "released" }]) {
      const all = await backend.punishments!(options);
      const slice = await backend.punishmentPage!(options, { offset: 2, limit: 3 });
      expect(slice).toEqual({ total: all.length, items: all.slice(2, 5) });
    }
  });
});

describe("投递记录分页", () => {
  const rows: NotificationDelivery[] = Array.from({ length: 7 }, (_, index) => ({
    groupId: `g${index % 2}`,
    requestId: `n${index}`,
    userId: "u1",
    status: index % 3 === 0 ? "failed" : "sent",
    detail: "",
    createdAt: new Date(BASE + index * 1000),
  }));

  it("内存已载入时不再读表，计数覆盖全部符合条件的记录", async () => {
    const { notifications, backend, state } = harness(rows);
    await notifications.load();
    const loaded = state.reads;

    const slice = await backend.deliveryPage!({}, { offset: 0, limit: 2 });

    expect(state.reads).toBe(loaded);
    expect(slice.total).toBe(7);
    expect(slice.items.map((item) => item.requestId)).toEqual(["n6", "n5"]);
    expect(slice.counts).toEqual([
      { status: "sent", count: 4 },
      { status: "failed", count: 3 },
    ]);
  });

  it("内存没载入成功时改读仓储，不会显示成空列表", async () => {
    const { backend, state } = harness(rows);
    const slice = await backend.deliveryPage!({ group: "g1" }, { offset: 0, limit: 50 });
    expect(state.reads).toBe(1);
    expect(slice.items.map((item) => item.requestId)).toEqual(["n5", "n3", "n1"]);
  });
});

describe("活动报名索引", () => {
  it("报名、取消、候补递补后，人数与名单一致且互不串活动", () => {
    const service = new ActivityService();
    const open = (title: string, capacity?: number): string => {
      const { activityId } = service.createActivity({
        groupId: "g1",
        title,
        createdBy: "boss",
        waitlistPromotion: "auto",
        ...(capacity !== undefined ? { capacity } : {}),
      });
      service.openActivity(activityId);
      return activityId;
    };
    const small = open("小活动", 1);
    const large = open("大活动");
    const first = service.joinActivity({ activityId: small, userId: "u1" });
    service.joinActivity({ activityId: small, userId: "u2" });
    service.joinActivity({ activityId: large, userId: "u1" });

    expect(service.countRegistrations(small)).toBe(1);
    expect(service.listWaitlist(small).map((entry) => entry.userId)).toEqual(["u2"]);

    expect(first.status).toBe("registered");
    if (first.status === "registered") {
      service.cancelRegistrationWithPromotion(first.registration.registrationId, "u1");
    }

    expect(service.listRegistrations(small).map((item) => item.userId)).toEqual(["u2"]);
    expect(service.countRegistrations(small)).toBe(1);
    expect(service.listWaitlist(small)).toEqual([]);
    expect(service.findRegistration(small, "u1")).toBeUndefined();
    expect(service.countRegistrations(large)).toBe(1);
  });
});

describe("按类型取绑定", () => {
  it("只返回那一类；不给类型时返回全部", async () => {
    const db = await openSqliteDatabase(SQLITE_MEMORY_PATH);
    const queryable = new SqliteQueryable(db);
    await migrate(queryable);
    const repository = new SqlIdentityBindingRepository(queryable);
    await repository.bind("user", "u1", "10001");
    await repository.bind("group", "g1", "50001");

    const groups = await repository.findAll("group");

    expect(groups.map((row) => row.officialId)).toEqual(["g1"]);
    expect(await repository.findAll()).toHaveLength(2);
    db.close();
  });
});

describe("规则引擎缓存", () => {
  it("已修改全局或本群关键词后立即按新词表判定", () => {
    const store = new GroupConfigStore();
    const judge = new MessageJudge(new RuleEngine(), store, undefined);
    const hits = (content: string): boolean =>
      judge.judge(newIncomingMessage("g1", "u1", "m1", content)).hit;

    store.setOverride({ groupId: "__default__", keywords: ["Alpha"] });
    expect(hits("say ALPHA now")).toBe(true);
    expect(hits("beta")).toBe(false);

    store.setOverride({ groupId: "g1", keywords: ["beta"] });
    expect(hits("alpha")).toBe(false);
    expect(hits("BETA")).toBe(true);

    store.setOverride({ groupId: "g1", regexRules: ["^\\d{3}$"] });
    expect(hits("123")).toBe(true);
    expect(RuleEngine.highestOf([])).toBe(ModerationAction.Allow);
  });
});
