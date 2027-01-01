import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startAdminApiIfEnabled } from "../src/app/boot/adminApi.js";
import type { Runtime } from "../src/app/runtimeTypes.js";
import type { AdminApiHost } from "../src/adminApi/host.js";
import { ADMIN_API_ROUTE_SCOPES } from "../src/adminApi/scopes.js";
import { createPersistentRuntime } from "./helpers/persistenceRuntime.js";
import {
  createSqliteTestDatabase,
  type TestDatabase,
} from "./helpers/testDatabases.js";

/**
 * 群管理员登录后台（ADR-0093）：用真实的服务装配和监听口，把**每个接口**都拿「只管 own-group 的
 * 群管理员」去碰一遍 other-group 的数据。新增接口没写进 `CASES` 会直接失败。
 */

const OWN = "own-group";
const OTHER = "other-group";
/** 别的群的人、标题、词都带这个前缀：响应里出现任何一个就是漏了。 */
const LEAK = /other-/u;

interface Case {
  /** 实际请求的路径（带上别的群的标识）。 */
  path: string;
  body?: Record<string, unknown>;
  /** 403 = 拒绝；404 = 当作不存在；200 = 能用，但响应里不能有别的群的东西。 */
  status: 200 | 400 | 403 | 404;
}

let db: TestDatabase;
let runtime: Runtime;
let host: AdminApiHost;
let otherPunishment = "";
let otherAppeal = "";
let otherActivity = "";
let ownActivity = "";
let otherAnnouncement = "";
let otherForm = "";
let otherTicket = "";

beforeAll(async () => {
  vi.stubEnv("ADMIN_API_ENABLED", "true");
  vi.stubEnv("ADMIN_API_PORT", "0");
  vi.stubEnv("ADMIN_API_SESSION_SECRET", "s".repeat(40));
  vi.stubEnv("ADMIN_API_WEB_DIR", "");
  db = await createSqliteTestDatabase();
  runtime = createPersistentRuntime(db.queryable);
  await runtime.load();
  await runtime.platform.set("adminApiRateLimitPerMinute", "0");
  runtime.permissions.grantGroupAdmin(OWN, "own-admin");
  runtime.permissions.grantModerator(OWN, "own-mod");
  runtime.permissions.grantGroupAdmin(OTHER, "other-admin");

  for (const [groupId, who] of [
    [OWN, "own"],
    [OTHER, "other"],
  ] as const) {
    runtime.joinAudit.submit(groupId, `${who}-applicant`, `${who}-reason`, `${who}-request`);
    const punishment = await runtime.punishments.create({
      groupId,
      userId: `${who}-member`,
      ruleReason: `${who}-rule`,
      actions: { recalled: true, muted: true, muteDurationSeconds: 600, kicked: false, blacklist: "" },
    });
    const { appeal } = await runtime.appeals.submit({
      punishment,
      userId: `${who}-member`,
      reason: `${who}-appeal`,
    });
    await runtime.blacklist.add({
      scope: "group",
      groupId,
      userId: `${who}-banned`,
      actorId: `${who}-admin`,
      reason: `${who}-ban`,
    });
    const activity = runtime.activity.createActivity({
      groupId,
      title: `${who}-title`,
      createdBy: `${who}-admin`,
    });
    const created = runtime.scheduledAnnouncements.create({
      groupId,
      cron: "0 9 * * *",
      content: { text: `${who}-text` },
      actorId: `${who}-admin`,
    });
    if (!created.ok) {
      throw new Error(created.error);
    }
    const form = runtime.forms.createFromText(groupId, `${who}-form | ${who}-question`, `${who}-admin`);
    runtime.forms.submit(form, `${who}-member`, [
      { question: `${who}-question`, answer: `${who}-answer` },
    ]);
    runtime.feedback.setEnabled(groupId, true, `${who}-admin`);
    const ticket = runtime.feedback.submit({
      groupId,
      userId: `${who}-member`,
      kind: "suggestion",
      content: `${who}-suggestion`,
    });
    if (who === "other") {
      otherForm = form.code;
      otherTicket = ticket.code;
      otherPunishment = punishment.recordId;
      otherAppeal = appeal.appealId;
      otherActivity = activity.code;
      otherAnnouncement = created.announcement.id;
    } else {
      ownActivity = activity.code;
    }
  }
  await runtime.blacklist.add({
    scope: "global",
    userId: "other-global",
    actorId: "root",
  });

  const started = await startAdminApiIfEnabled(runtime);
  if (!started) {
    throw new Error("监听口没起来");
  }
  host = started;
});

afterAll(async () => {
  await host.close();
  await runtime.flush();
  await db.cleanup();
  vi.unstubAllEnvs();
});

async function exchange(userId: string): Promise<Response> {
  const { token } = await runtime.adminApiHost!.tokens!.issue({
    userId,
    ttlMs: 60_000,
  });
  return fetch(`${host.url}/auth/token`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-request": "1" },
    body: JSON.stringify({ token }),
  });
}

/** 同一个账号只登录一次：兑换令牌按 IP 每分钟限 10 次。 */
const cookies = new Map<string, string>();

async function login(userId: string): Promise<string> {
  const known = cookies.get(userId);
  if (known !== undefined) {
    return known;
  }
  const response = await exchange(userId);
  expect(response.status).toBe(200);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  cookies.set(userId, cookie);
  return cookie;
}

function call(
  cookie: string,
  method: string,
  path: string,
  body?: Record<string, unknown>,
): Promise<Response> {
  return fetch(`${host.url}${path}`, {
    method,
    headers: {
      cookie,
      "x-admin-request": "1",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

/** `方法 路由` → 拿别的群去碰它的请求。 */
function cases(): Record<string, Case> {
  const announcement = `/api/scheduled-announcements/${otherAnnouncement}`;
  const form = `/api/forms/${otherForm}`;
  const later = new Date(Date.now() + 86_400_000).toISOString();
  return {
    // 平台级：群管理员一律进不去
    "GET /api/status": { path: "/api/status", status: 403 },
    "GET /api/tasks": { path: "/api/tasks", status: 403 },
    "GET /api/health": { path: "/api/health", status: 403 },
    "GET /api/settings": { path: "/api/settings", status: 403 },
    "GET /api/rules/overrides": { path: "/api/rules/overrides", status: 403 },
    "GET /api/notify/topics": { path: "/api/notify/topics", status: 403 },
    "GET /api/notify/subscriptions": { path: `/api/notify/subscriptions?group=${OWN}`, status: 403 },
    "GET /api/aliases": { path: "/api/aliases", status: 403 },
    "GET /api/permissions": { path: `/api/permissions?group=${OWN}`, status: 403 },
    "GET /api/identities": { path: "/api/identities", status: 403 },
    "GET /api/tokens": { path: "/api/tokens", status: 403 },
    "GET /api/private/faqs": { path: "/api/private/faqs", status: 403 },
    "GET /api/private/menu": { path: "/api/private/menu", status: 403 },
    "POST /api/health/modules/:key/retry": { path: "/api/health/modules/join/retry", status: 403 },
    "PUT /api/notify/levels": { path: "/api/notify/levels", body: { topic: "join", level: 110 }, status: 403 },
    "POST /api/notify/levels/reset": { path: "/api/notify/levels/reset", status: 403 },
    "PUT /api/aliases": { path: "/api/aliases", body: { alias: "a", target: "b" }, status: 403 },
    "DELETE /api/aliases/:alias": { path: "/api/aliases/a", status: 403 },
    "PUT /api/settings": { path: "/api/settings", body: { key: "digestHour", value: "8" }, status: 403 },
    "DELETE /api/settings/:key": { path: "/api/settings/digestHour", status: 403 },
    "POST /api/permissions": {
      path: "/api/permissions",
      body: { action: "grant", role: "moderator", group: OWN, userId: "x" },
      status: 403,
    },
    "POST /api/tokens/revoke": { path: "/api/tokens/revoke", body: { user: "x" }, status: 403 },
    "POST /api/private/faqs": {
      path: "/api/private/faqs",
      body: { question: "q", keywords: ["k"], answer: "a" },
      status: 403,
    },
    "PUT /api/private/faqs/:id": {
      path: "/api/private/faqs/1",
      body: { question: "q", keywords: ["k"], answer: "a" },
      status: 403,
    },
    "DELETE /api/private/faqs/:id": { path: "/api/private/faqs/1", status: 403 },
    "POST /api/private/menu/enable": { path: "/api/private/menu/enable", body: {}, status: 403 },
    "POST /api/private/menu/disable": { path: "/api/private/menu/disable", body: {}, status: 403 },
    "POST /api/deploy/rollback": { path: "/api/deploy/rollback", body: {}, status: 403 },

    // 群级列表：不带群时只给自己的群，或要求带群
    "GET /api/pending": { path: "/api/pending", status: 200 },
    "GET /api/activities": { path: `/api/activities?group=${OTHER}`, status: 200 },
    "GET /api/activities/fields": { path: "/api/activities/fields", status: 200 },
    "GET /api/people": { path: "/api/people?q=other-member", status: 200 },
    "GET /api/people/:userId": { path: "/api/people/other-member", status: 404 },

    // 群级读：指名别的群就拒绝
    "GET /api/audit": { path: `/api/audit?group=${OTHER}`, status: 403 },
    "GET /api/audit/export.csv": { path: `/api/audit/export.csv?group=${OTHER}`, status: 403 },
    "GET /api/join/list": { path: `/api/join/list?group=${OTHER}`, status: 403 },
    "GET /api/rules": { path: `/api/rules?group=${OTHER}`, status: 403 },
    "GET /api/rules/history": { path: `/api/rules/history?group=${OTHER}`, status: 403 },
    "POST /api/rules/try": {
      path: "/api/rules/try",
      body: { group: OTHER, kind: "message", text: "x" },
      status: 403,
    },
    "GET /api/notify/deliveries": { path: `/api/notify/deliveries?group=${OTHER}`, status: 403 },
    "GET /api/punishments": { path: `/api/punishments?group=${OTHER}`, status: 403 },
    "GET /api/blacklist": { path: `/api/blacklist?group=${OTHER}`, status: 403 },
    "GET /api/appeals": { path: `/api/appeals?group=${OTHER}`, status: 403 },
    "GET /api/reports": { path: `/api/reports?group=${OTHER}`, status: 403 },
    "GET /api/reports/export.csv": { path: `/api/reports/export.csv?group=${OTHER}`, status: 403 },
    "GET /api/scheduled-announcements": { path: `/api/scheduled-announcements?group=${OTHER}`, status: 403 },
    "GET /api/scheduled-announcements/:id/image": { path: `${announcement}/image`, status: 403 },
    "GET /api/forms": { path: `/api/forms?group=${OTHER}`, status: 403 },
    "GET /api/forms/:code": { path: form, status: 403 },
    "GET /api/forms/:code/export.csv": { path: `${form}/export.csv?full=1`, status: 403 },
    "GET /api/feedback": { path: `/api/feedback?group=${OTHER}`, status: 403 },
    "GET /api/activities/:code/export.csv": { path: `/api/activities/${otherActivity}/export.csv`, status: 403 },

    // 群级写：动不了别的群的任何东西
    "POST /api/join/sync": { path: "/api/join/sync", body: { group: OTHER }, status: 403 },
    "PUT /api/join/list": {
      path: "/api/join/list",
      body: { group: OTHER, entries: [{ name: "张三" }], keepDays: 30 },
      status: 403,
    },
    "PUT /api/join/list/expiry": {
      path: "/api/join/list/expiry",
      body: { group: OTHER, keepDays: 7 },
      status: 403,
    },
    "DELETE /api/join/list": { path: `/api/join/list?group=${OTHER}`, status: 403 },
    "POST /api/pending/:requestId/approve": { path: "/api/pending/other-request/approve", status: 403 },
    "POST /api/pending/:requestId/reject": { path: "/api/pending/other-request/reject", body: {}, status: 403 },
    "PUT /api/rules": {
      path: "/api/rules",
      body: { group: OTHER, field: "warningMessage", value: "x" },
      status: 403,
    },
    "POST /api/rules/keywords": {
      path: "/api/rules/keywords",
      body: { group: OTHER, action: "add", words: ["x"] },
      status: 403,
    },
    "POST /api/rules/reset-fields": {
      path: "/api/rules/reset-fields",
      body: { group: OTHER, fields: ["warningMessage"] },
      status: 403,
    },
    "POST /api/rules/reset": { path: "/api/rules/reset", body: { group: OTHER }, status: 403 },
    "POST /api/rules/revert": {
      path: "/api/rules/revert",
      body: { group: OTHER, changeId: "x" },
      status: 403,
    },
    "POST /api/notify/test": { path: "/api/notify/test", body: { group: OTHER }, status: 403 },
    "POST /api/punishments/:code/:action": {
      path: `/api/punishments/${otherPunishment}/release`,
      body: {},
      status: 403,
    },
    "POST /api/blacklist": {
      path: "/api/blacklist",
      body: { scope: "group", group: OTHER, userId: "x" },
      status: 403,
    },
    "DELETE /api/blacklist/:userId": { path: `/api/blacklist/other-banned?group=${OTHER}`, status: 403 },
    "POST /api/appeals/:code/:decision": { path: `/api/appeals/${otherAppeal}/accept`, body: {}, status: 403 },
    "POST /api/activities": { path: "/api/activities", body: { group: OTHER, title: "x" }, status: 403 },
    "POST /api/activities/:code/copy": {
      path: `/api/activities/${otherActivity}/copy`,
      body: {},
      status: 403,
    },
    "POST /api/activities/:code/share": {
      path: `/api/activities/${otherActivity}/share`,
      body: {},
      status: 403,
    },
    "PUT /api/activities/:code": {
      path: `/api/activities/${otherActivity}`,
      body: { field: "title", value: "x" },
      status: 403,
    },
    // 自己的活动也不能绑到别人的群
    "POST /api/activities/:code/groups": {
      path: `/api/activities/${ownActivity}/groups`,
      body: { group: OTHER },
      status: 403,
    },
    "DELETE /api/activities/:code/groups/:group": {
      path: `/api/activities/${otherActivity}/groups/${OTHER}`,
      status: 403,
    },
    "POST /api/activities/:code/:action": { path: `/api/activities/${otherActivity}/open`, body: {}, status: 403 },
    "POST /api/forms": {
      path: "/api/forms",
      body: { group: OTHER, title: "x", questions: "q", endsAt: later },
      status: 403,
    },
    "PUT /api/forms/:code": {
      path: form,
      body: { title: "x", questions: "q", endsAt: later },
      status: 403,
    },
    "DELETE /api/forms/:code": { path: form, status: 403 },
    "POST /api/forms/:code/send": { path: `${form}/send`, body: {}, status: 403 },
    "POST /api/forms/:code/close": { path: `${form}/close`, body: {}, status: 403 },
    "PUT /api/feedback/box": {
      path: "/api/feedback/box",
      body: { group: OTHER, enabled: false },
      status: 403,
    },
    // 看不到的和不存在的一样回 404
    "POST /api/feedback/:code/:decision": { path: `/api/feedback/${otherTicket}/done`, body: {}, status: 404 },
    "POST /api/scheduled-announcements": {
      path: "/api/scheduled-announcements",
      body: { group: OTHER, cron: "0 9 * * *", text: "x" },
      status: 403,
    },
    "PUT /api/scheduled-announcements/:id": { path: announcement, body: { enabled: false }, status: 403 },
    "DELETE /api/scheduled-announcements/:id": { path: announcement, status: 403 },
    "POST /api/scheduled-announcements/:id/image": {
      path: `${announcement}/image`,
      body: { data: "iVBORw0KGgo=" },
      status: 403,
    },
    "DELETE /api/scheduled-announcements/:id/image": { path: `${announcement}/image`, status: 403 },
    "POST /api/scheduled-announcements/:id/send": { path: `${announcement}/send`, body: {}, status: 403 },
  };
}

describe("群管理员登录后台：每个接口都按群限制", () => {
  it("每个登记过的接口都有一条越权用例", () => {
    expect(Object.keys(cases()).sort()).toEqual(
      ADMIN_API_ROUTE_SCOPES.map((rule) => `${rule.method} ${rule.url}`).sort(),
    );
  });

  it("碰其他群：全部被拒绝，或者响应里没有其他群的内容", async () => {
    const cookie = await login("own-admin");
    const wrong: string[] = [];
    for (const [route, { path, body, status }] of Object.entries(cases())) {
      const response = await call(cookie, route.split(" ")[0]!, path, body);
      const text = await response.text();
      if (response.status !== status || LEAK.test(text)) {
        wrong.push(`${route} → ${response.status}（应为 ${status}）${text.slice(0, 200)}`);
      }
    }
    expect(wrong).toEqual([]);
    // 别的群什么都没变
    expect(runtime.joinAudit.listPending().map((item) => item.requestId)).toContain(
      "other-request",
    );
    expect(runtime.punishments.get(otherPunishment)?.status).toBe("active");
    expect(runtime.appeals.get(otherAppeal)?.status).toBe("pending");
    expect(runtime.blacklist.hasGroup(OTHER, "other-banned")).toBe(true);
    expect(runtime.scheduledAnnouncements.list(OTHER)).toHaveLength(1);
    expect(runtime.forms.find(otherForm)).toMatchObject({ title: "other-form" });
    expect(runtime.feedback.isEnabled(OTHER)).toBe(true);
    expect(runtime.feedback.submittedBy("other-member")[0]?.status).toBe("pending");
  });

  it("不带群的列表：要么要求带群，要么只有自己的群", async () => {
    const cookie = await login("own-admin");
    for (const path of [
      "/api/audit",
      "/api/audit/export.csv",
      "/api/punishments",
      "/api/appeals",
      "/api/notify/deliveries",
      "/api/reports",
      "/api/reports/export.csv",
      "/api/activities",
      "/api/pending",
      "/api/forms",
      "/api/feedback",
      `/api/blacklist?group=${OWN}`,
      "/auth/me",
    ]) {
      const response = await call(cookie, "GET", path);
      const text = await response.text();
      expect([200, 400, 403], path).toContain(response.status);
      expect(text, path).not.toMatch(LEAK);
    }
  });

  it("自己的群照常能看能改；审核员改不了规则", async () => {
    const admin = await login("own-admin");
    const me = await (await call(admin, "GET", "/auth/me")).json();
    expect(me).toMatchObject({
      userId: "own-admin",
      permissions: { platformLevel: 0, groups: [{ groupId: OWN, level: 130 }] },
    });
    const pending = await (await call(admin, "GET", "/api/pending")).text();
    expect(pending).toContain("own-request");
    for (const path of ["punishments", "appeals", "audit", "reports", "blacklist", "rules"]) {
      expect((await call(admin, "GET", `/api/${path}?group=${OWN}`)).status, path).toBe(200);
    }
    const rule = { group: OWN, field: "warningMessage", value: "请注意" };
    expect((await call(admin, "PUT", "/api/rules", rule)).status).toBe(200);

    const mod = await login("own-mod");
    expect((await call(mod, "GET", `/api/punishments?group=${OWN}`)).status).toBe(200);
    expect((await call(mod, "PUT", "/api/rules", rule)).status).toBe(403);
    expect((await call(mod, "GET", `/api/rules/history?group=${OWN}`)).status).toBe(403);
    // 全局规则的记录和试用，群管理员也碰不到
    expect((await call(admin, "GET", "/api/rules/history?group=__default__")).status).toBe(403);
    const tryGlobal = { group: "__default__", kind: "message", text: "x" };
    expect((await call(admin, "POST", "/api/rules/try", tryGlobal)).status).toBe(403);
    expect((await call(mod, "GET", `/api/reports?group=${OWN}`)).status).toBe(403);
  });

  it("审核员无法查看收集表内容；举报与意见里无法查看提交人", async () => {
    const mod = await login("own-mod");
    expect((await call(mod, "GET", `/api/forms?group=${OWN}`)).status).toBe(403);
    const forMod = await call(mod, "GET", `/api/feedback?group=${OWN}`);
    expect(forMod.status).toBe(200);
    const text = await forMod.text();
    expect(text).toContain("own-suggestion");
    expect(text).not.toContain("own-member");

    const admin = await login("own-admin");
    expect((await call(admin, "GET", `/api/forms?group=${OWN}`)).status).toBe(200);
    const forAdmin = await (await call(admin, "GET", `/api/feedback?group=${OWN}`)).text();
    expect(forAdmin).toContain("own-member");
  });

  it("黑名单按 #短码 加人，落的是那个人的真实 ID", async () => {
    const cookie = await login("own-admin");
    const code = runtime.shortCodes.label("user", "own-target");
    const response = await call(cookie, "POST", "/api/blacklist", {
      scope: "group",
      group: OWN,
      userId: code,
    });
    expect(response.status).toBe(200);
    expect(runtime.blacklist.hasGroup(OWN, "own-target")).toBe(true);
  });
});

describe("到期时间（接口）", () => {
  it("拉黑和授权带天数；写错回 400；全局超管不能设到期", async () => {
    const root = await login("root");
    const ban = { scope: "group", group: OWN, userId: "own-expiring" };
    expect((await call(root, "POST", "/api/blacklist", { ...ban, days: "30" })).status).toBe(400);
    expect(runtime.blacklist.hasGroup(OWN, "own-expiring")).toBe(false);
    expect((await call(root, "POST", "/api/blacklist", { ...ban, days: 30 })).status).toBe(200);
    const list = (await (await call(root, "GET", `/api/blacklist?group=${OWN}`)).json()) as {
      entries: Array<{ userId: string; expiresAt?: string }>;
    };
    expect(list.entries.find((item) => item.userId === "own-expiring")?.expiresAt).toBeDefined();

    const grant = { action: "grant", role: "moderator", group: OWN, userId: "own-temp-mod" };
    const granted = await (
      await call(root, "POST", "/api/permissions", { ...grant, days: 7 })
    ).json();
    expect(granted).toMatchObject({ changed: true, message: expect.stringContaining("到期") });
    // 改成永久也算改动；已经是永久就不算
    expect(await (await call(root, "POST", "/api/permissions", grant)).json()).toMatchObject({
      changed: true,
    });
    expect(await (await call(root, "POST", "/api/permissions", grant)).json()).toMatchObject({
      changed: false,
    });
    const superGrant = { action: "grant", role: "super", userId: "own-x", days: 7 };
    expect((await call(root, "POST", "/api/permissions", superGrant)).status).toBe(400);
    expect(runtime.permissions.isSuperAdmin("own-x")).toBe(false);
  });
});

describe("群管理员登录后台：谁能登录", () => {
  it("没有任何群权限的人兑换不了会话", async () => {
    const response = await exchange("nobody");
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("权限被撤销后，已登录的页面下一次请求就失效", async () => {
    runtime.permissions.grantModerator(OWN, "own-temp");
    const cookie = await login("own-temp");
    expect((await call(cookie, "GET", "/api/pending")).status).toBe(200);

    runtime.permissions.revokeModerator(OWN, "own-temp");
    const denied = await call(cookie, "GET", "/api/pending");
    expect(denied.status).toBe(401);
    expect(await denied.json()).toMatchObject({ error: "access_revoked" });

    // 会话已经销毁：重新授权也要重新登录
    runtime.permissions.grantModerator(OWN, "own-temp");
    expect((await call(cookie, "GET", "/api/pending")).status).toBe(401);
  });

  it("全局超管关闭开关后，群管理员立即登出，超管不受影响", async () => {
    const admin = await login("own-admin");
    const root = await login("root");
    await runtime.platform.set("adminApiGroupLogin", "off");
    try {
      expect((await call(admin, "GET", "/api/pending")).status).toBe(401);
      expect((await exchange("own-admin")).status).toBe(403);
      expect((await call(root, "GET", "/api/pending")).status).toBe(200);
    } finally {
      await runtime.platform.set("adminApiGroupLogin", "on");
    }
  });
});
