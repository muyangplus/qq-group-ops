import { describe, expect, it } from "vitest";

import { createAdminApiBackend } from "../src/adminApi/backend.js";
import { loadAdminApiConfig } from "../src/adminApi/config.js";
import { buildAdminApiServer } from "../src/adminApi/server.js";
import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { ActivityService } from "../src/modules/activity/activity.js";
import { ActivityExportService } from "../src/modules/activity/activityExport.js";
import { JoinDecisionMode } from "../src/kernel/enums.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { JoinApprovalService } from "../src/modules/join/joinApproval.js";
import { JoinAuditService } from "../src/modules/join/joinAudit.js";
import { JoinListService } from "../src/modules/join/joinList.js";
import { JoinRuleEvaluator } from "../src/modules/join/joinRules.js";
import { PermissionService } from "../src/modules/permissions/permissions.js";
import { MemberRoster } from "../src/modules/profile/memberRoster.js";
import { DEFAULT_GROUP_ID, GroupConfigStore } from "../src/modules/rules/groupConfig.js";

/** 都是编的名字。 */
const ENTRIES = [
  { name: "张三", className: "材化2211" },
  { name: "李四", className: "材化2212" },
];

function harness() {
  const auditLog = new AuditLogStore();
  const joinAudit = new JoinAuditService(auditLog);
  const configStore = new GroupConfigStore({ groupId: DEFAULT_GROUP_ID });
  const joinLists = new JoinListService();
  const joinRules = new JoinRuleEvaluator();
  joinRules.setLists(joinLists);
  joinRules.setRoster(
    MemberRoster.fromIndex({ classes: ["材化2211", "材化2212"], majors: ["材料化学"] }),
  );
  const backend = createAdminApiBackend({
    permissions: new PermissionService({
      superAdminIds: new Set(["boss"]),
      groupAdminIds: new Map([["g1", new Set(["admin"])]]),
      moderatorIds: new Map([["g1", new Set(["mod"])]]),
    }),
    auditLog,
    joinAudit,
    joinLists,
    joinRules,
    joinApproval: new JoinApprovalService(
      new FakeQQOfficialAPI(),
      joinAudit,
      configStore,
      joinRules,
    ),
    configStore,
    activity: new ActivityService(),
    activityExport: new ActivityExportService({
      profiles: { get: () => undefined },
    }),
    mode: "fake",
  });
  return { backend, auditLog, joinAudit, configStore };
}

const imported = { groupId: "g1", entries: ENTRIES, keepDays: 30, actorId: "admin" };

describe("入群名单：管理 API 后端", () => {
  it("导入、修改删除时间、删除都要本群群管理员", async () => {
    const { backend, auditLog } = harness();
    const input = { ...imported, actorId: "mod" };
    await expect(backend.replaceJoinList(input)).rejects.toMatchObject({ statusCode: 403 });
    await expect(backend.keepJoinList(input)).rejects.toMatchObject({ statusCode: 403 });
    await expect(backend.removeJoinList(input)).rejects.toMatchObject({ statusCode: 403 });
    expect(auditLog.all().every(({ action }) => action === "admin_api:denied")).toBe(true);
  });

  it("回执和审计里只有数量，没有姓名", async () => {
    const { backend, auditLog } = harness();
    const result = await backend.replaceJoinList({
      ...imported,
      entries: [...ENTRIES, ENTRIES[0]!],
    });
    expect(result.message).toContain("已导入 2 人（移除 1 行重复数据）");
    await backend.keepJoinList({ ...imported, keepDays: 7 });
    const removed = await backend.removeJoinList(imported);
    expect(removed.list).toBeNull();

    const audits = auditLog.all();
    expect(audits.map(({ action }) => action).sort()).toEqual([
      "admin_api:join_list_expiry",
      "admin_api:join_list_import",
      "admin_api:join_list_remove",
    ]);
    expect(JSON.stringify([result, removed, audits])).not.toMatch(/张三|李四/u);
  });

  it("内容不合格回 400，没有名单可改可删回 404", async () => {
    const { backend } = harness();
    await expect(
      backend.replaceJoinList({ ...imported, keepDays: 999 }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(backend.keepJoinList(imported)).rejects.toMatchObject({ statusCode: 404 });
    await expect(backend.removeJoinList(imported)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("待审批列表带上核对结果", async () => {
    const { backend, joinAudit } = harness();
    await backend.replaceJoinList(imported);
    joinAudit.submit("g1", "u1", "材化2211 张三", "r1");
    joinAudit.submit("g2", "u2", "材化2211 张三", "r2");
    const [first, second] = await backend.pending();
    expect(first?.listCheck).toEqual({ outcome: "matched", sameName: false });
    expect(second).not.toHaveProperty("listCheck");
  });
});

describe("入群名单：HTTP", () => {
  const TOKEN = "t".repeat(40);

  async function open() {
    const { backend } = harness();
    const { app } = buildAdminApiServer({
      config: loadAdminApiConfig({
        ADMIN_API_ENABLED: "true",
        ADMIN_API_SESSION_SECRET: "y".repeat(40),
      }),
      tokens: {
        issue: async () => ({ token: "", expiresAt: new Date() }),
        redeem: async (token) => token.replace(TOKEN, "") || undefined,
        pruneExpired: async () => {},
        countActive: async () => 0,
        listActive: async () => [],
        revokeActiveForUser: async () => 0,
      },
      version: "test",
      readers: backend,
      writers: backend,
      readAccessOf: async (userId: string) => ({
        platformLevel: 0,
        groups: [{ groupId: "g1", level: userId === "admin" ? 130 : 120 }],
      }),
    });
    const as = async (userId: string) => {
      const login = await app.inject({
        method: "POST",
        url: "/auth/token",
        headers: { "x-admin-request": "1" },
        payload: { token: `${TOKEN}${userId}` },
      });
      const cookie = String(login.headers["set-cookie"]).split(";")[0]!;
      return (method: "GET" | "PUT" | "DELETE", url: string, payload?: object) =>
        app.inject({
          method,
          url,
          headers: { cookie, "x-admin-request": "1" },
          ...(payload ? { payload } : {}),
        });
    };
    return as;
  }

  it("审核员无法查看名单概况；群管理员看得到，但无法读取里面的人", async () => {
    const as = await open();
    const admin = await as("admin");
    const put = await admin("PUT", "/api/join/list", {
      group: "g1",
      entries: ENTRIES,
      keepDays: 30,
    });
    expect(put.statusCode).toBe(200);

    const view = await admin("GET", "/api/join/list?group=g1");
    expect(view.json().list).toMatchObject({ total: 2 });
    expect(view.body).not.toMatch(/张三|李四/u);

    const mod = await as("mod");
    expect((await mod("GET", "/api/join/list?group=g1")).statusCode).toBe(403);
    expect((await admin("GET", "/api/join/list?group=g2")).statusCode).toBe(403);
    expect((await admin("DELETE", "/api/join/list?group=g1")).statusCode).toBe(200);
    expect((await admin("GET", "/api/join/list?group=g1")).json().list).toBeNull();
  });

  it("格式不对回 400", async () => {
    const admin = await (await open())("admin");
    for (const body of [
      { group: "g1", keepDays: 30 },
      { group: "g1", keepDays: 30, entries: [{ className: "材化2211" }] },
      { group: "g1", entries: ENTRIES },
      { entries: ENTRIES, keepDays: 30 },
    ]) {
      expect((await admin("PUT", "/api/join/list", body)).statusCode).toBe(400);
    }
  });

  it("规则测试按名单判断，并写明核对结果", async () => {
    const { backend, configStore } = harness();
    configStore.setOverride({
      groupId: "g1",
      joinDecision: JoinDecisionMode.ApproveOnMatch,
      joinRequireListed: true,
    });
    await backend.replaceJoinList(imported);
    const tryJoin = (text: string) => backend.tryRuleJoin!({ groupId: "g1", text });
    expect((await tryJoin("姓名：张三 班级：材化2211")).action).toBe("approve");
    const other = await tryJoin("姓名：王五 班级：材化2211");
    expect(other.action).toBe("manual");
    expect(other.reasons.join("")).toContain("本群名单中没有这个姓名");
  });
});
