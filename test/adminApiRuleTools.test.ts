import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadAdminApiConfig } from "../src/adminApi/config.js";
import { buildAdminApiServer } from "../src/adminApi/server.js";
import { DEFAULT_GROUP_ID } from "../src/modules/rules/groupConfig.js";
import { FakeQueryable } from "./helpers/fakeQueryable.js";
import { createPersistentRuntime } from "./helpers/persistenceRuntime.js";

/** 规则的改动记录、改回和试一试：真实装配 + 真实路由。 */

const ENV = {
  ADMIN_API_ENABLED: "true",
  ADMIN_API_SESSION_SECRET: "rule-tools-session-secret-abcdefghijklmnop",
};

beforeEach(() => {
  for (const [key, value] of Object.entries(ENV)) {
    vi.stubEnv(key, value);
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
});

function build() {
  const runtime = createPersistentRuntime(new FakeQueryable());
  const { backend } = runtime.adminApiHost!;
  runtime.permissions.grantGroupAdmin("g1", "admin");
  runtime.permissions.grantModerator("g1", "mod");
  const issued = new Map<string, string>();
  const { app } = buildAdminApiServer({
    config: loadAdminApiConfig(ENV),
    tokens: {
      issue: async () => ({ token: "", expiresAt: new Date() }),
      redeem: async (token) => issued.get(token),
      pruneExpired: async () => undefined,
      countActive: async () => 0,
      listActive: async () => [],
      revokeActiveForUser: async () => 0,
    },
    version: "test",
    readers: backend,
    writers: backend,
    readAccessOf: (userId) => backend.permissionsOf(userId),
  });

  const cookies = new Map<string, string>();
  const cookieOf = async (userId: string): Promise<string> => {
    const known = cookies.get(userId);
    if (known) {
      return known;
    }
    issued.set(`token-${userId}`, userId);
    const login = await app.inject({
      method: "POST",
      url: "/auth/token",
      headers: { "x-admin-request": "1" },
      payload: { token: `token-${userId}` },
    });
    const cookie = String([login.headers["set-cookie"]].flat()[0]).split(";")[0]!;
    cookies.set(userId, cookie);
    return cookie;
  };
  const call = async (
    userId: string,
    method: "GET" | "POST" | "PUT",
    url: string,
    payload?: Record<string, unknown>,
  ) => {
    const response = await app.inject({
      method,
      url,
      headers: { cookie: await cookieOf(userId), "x-admin-request": "1" },
      ...(payload ? { payload } : {}),
    });
    return { status: response.statusCode, body: response.json() };
  };
  const tryRule = (userId: string, payload: Record<string, unknown>) =>
    call(userId, "POST", "/api/rules/try", { group: "g1", kind: "message", ...payload });
  return { runtime, call, tryRule };
}

describe("改动记录与改回", () => {
  it("一次改多项记一条；改回后规则复原，再记一条，审计不带具体值", async () => {
    const { runtime, call } = build();
    await call("admin", "PUT", "/api/rules", {
      group: "g1",
      updates: [
        { field: "keywords", value: "甲词" },
        { field: "muteDurationSeconds", value: "60" },
      ],
    });
    const { body } = await call("admin", "GET", "/api/rules/history?group=g1");
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ actorId: "admin", revert: { conflicts: [] } });
    expect(body.items[0].fields).toHaveLength(2);

    const reverted = await call("admin", "POST", "/api/rules/revert", {
      group: "g1",
      changeId: body.items[0].changeId,
    });
    expect(reverted.status).toBe(200);
    expect(runtime.configStore.overriddenFields("g1").size).toBe(0);
    const audit = runtime.auditLog
      .all()
      .find((record) => record.action === "admin_api:rule_revert");
    expect(audit?.reason).toContain("关键词");
    expect(audit?.reason).not.toContain("甲词");

    const again = await call("admin", "POST", "/api/rules/revert", {
      group: "g1",
      changeId: body.items[0].changeId,
    });
    expect(again.status).toBe(400);
  });

  it("群里发指令改的也记得到", async () => {
    const { runtime, call } = build();
    runtime.identityMap.bindUser("admin", "10002");
    runtime.identityMap.bindGroup("g1", "654321");
    await runtime.commandService.handle("g1", "admin", "/rules set flood on");
    const { body } = await call("admin", "GET", "/api/rules/history?group=g1");
    expect(body.items[0]).toMatchObject({
      actorId: "admin",
      fields: [{ field: "floodEnabled" }],
    });
  });

  it("看和改回都要群管理员；全局的只有平台超管；不能拿别的群的记录来改", async () => {
    const { runtime, call } = build();
    runtime.configStore.setOverride({ groupId: DEFAULT_GROUP_ID, blockLinks: true });
    const [change] = runtime.ruleHistory.list(DEFAULT_GROUP_ID);
    const url = (group: string): string => `/api/rules/history?group=${group}`;
    expect((await call("mod", "GET", url("g1"))).status).toBe(403);
    expect((await call("admin", "GET", url("g2"))).status).toBe(403);
    expect((await call("admin", "GET", url(DEFAULT_GROUP_ID))).status).toBe(403);
    expect((await call("root", "GET", url(DEFAULT_GROUP_ID))).status).toBe(200);
    const revert = (userId: string, group: string) =>
      call(userId, "POST", "/api/rules/revert", { group, changeId: change!.changeId });
    expect((await revert("admin", DEFAULT_GROUP_ID)).status).toBe(403);
    expect((await revert("admin", "g1")).status).toBe(404);
    expect((await revert("mod", "g1")).status).toBe(403);
    expect(runtime.configStore.default.blockLinks).toBe(true);
  });
});

describe("试一试", () => {
  it("命中关键词：说明怎么处理和为什么，不留下任何记录", async () => {
    const { runtime, tryRule } = build();
    runtime.configStore.setOverride({
      groupId: "g1",
      keywords: ["兼职刷单"],
      punishActions: { warn: true, recall: true, mute: true, kick: false, blacklist: false },
    });
    const audits = runtime.auditLog.all().length;
    const { status, body } = await tryRule("mod", { text: "诚招兼职刷单，日结" });
    expect(status).toBe(200);
    expect(body).toMatchObject({
      outcome: "punish",
      handling: "撤回消息 + 禁言 10 分钟",
      reasons: ["命中关键词：兼职刷单"],
    });
    expect((await tryRule("mod", { text: "今天天气不错" })).body.outcome).toBe("pass");
    expect(runtime.auditLog.all()).toHaveLength(audits);
    expect(runtime.punishments.listAll()).toEqual([]);
  });

  it("可以当作新人、当作第几次违规来试", async () => {
    const { runtime, tryRule } = build();
    runtime.configStore.setOverride({
      groupId: "g1",
      blockLinks: true,
      adNewcomerDays: 7,
      escalationEnabled: true,
    });
    const text = "看 https://evil.example/a";
    expect((await tryRule("mod", { text })).body.outcome).toBe("pass");
    expect((await tryRule("mod", { text, newcomer: true, offenses: 2 })).body).toMatchObject({
      outcome: "punish",
      handling: "撤回消息 + 禁言 1 天",
      reasons: [expect.stringContaining("外部链接"), "按屡犯加重算，这是第 3 次"],
    });
  });

  it("可以指定星期和时间，看时段里的规则", async () => {
    const { runtime, tryRule } = build();
    runtime.configStore.setOverride({
      groupId: "g1",
      schedules: [{ start: "23:00", end: "07:00", days: [6], set: { blockLinks: true } }],
    });
    const text = "https://evil.example/a";
    expect((await tryRule("mod", { text, day: 0, time: "02:00" })).body).toMatchObject({
      outcome: "punish",
      schedule: "周六 23:00 到次日 07:00",
    });
    expect((await tryRule("mod", { text, day: 0, time: "12:00" })).body.outcome).toBe("pass");
    expect((await tryRule("mod", { text, day: 0, time: "1点" })).status).toBe(400);
  });

  it("入群回答：给出处理结果和发给申请人的理由，不产生申请", async () => {
    const { runtime, tryRule } = build();
    runtime.configStore.setOverride({
      groupId: "g1",
      joinDecision: "reject_on_mismatch" as never,
      joinAnswerPattern: "^暗号",
    });
    const wrong = await tryRule("mod", { kind: "join", text: "你好" });
    expect(wrong.body).toMatchObject({ action: "reject" });
    expect(wrong.body.rejectReason).not.toBe("");
    expect(wrong.body.rejectReason).not.toContain("暗号");
    const right = await tryRule("mod", { kind: "join", text: "暗号 1" });
    expect(right.body).toMatchObject({ action: "manual", missing: [], rejectReason: "" });
    runtime.configStore.setOverride({ groupId: "g1", joinAuditEnabled: false });
    expect((await tryRule("mod", { kind: "join", text: "你好" })).body.action).toBe("manual");
    expect(runtime.joinAudit.listPending()).toEqual([]);
  });

  it("审核员只能试自己的群", async () => {
    const { tryRule } = build();
    expect((await tryRule("mod", { group: "g2", text: "a" })).status).toBe(403);
    expect((await tryRule("mod", { group: DEFAULT_GROUP_ID, text: "a" })).status).toBe(403);
    expect((await tryRule("mod", { text: "a", offenses: 99 })).status).toBe(400);
  });
});
