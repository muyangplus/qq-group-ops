import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { AdminTokenRepository } from "../src/adminApi/adminTokenRepository.js";
import { createAdminApiBackend } from "../src/adminApi/backend.js";
import { loadAdminApiConfig } from "../src/adminApi/config.js";
import { buildAdminApiServer } from "../src/adminApi/server.js";
import { ActivityService } from "../src/modules/activity/activity.js";
import { ActivityExportService } from "../src/modules/activity/activityExport.js";
import { FeedbackService } from "../src/modules/feedback/feedbackService.js";
import { FormService } from "../src/modules/forms/formService.js";
import {
  auditLog,
  configStore,
  identityMap,
  joinApproval,
  joinAudit,
  permissions,
} from "./helpers/commandHarness.js";

/** 收集表、举报意见的 HTTP 层：接真实后端，只看「谁能拿到什么」。 */

const CONFIG = loadAdminApiConfig({
  ADMIN_API_ENABLED: "true",
  ADMIN_API_SESSION_SECRET: "y".repeat(40),
  ADMIN_API_PUBLIC_BASE_URL: "https://ops.example.com",
});

/** 令牌就是用户 id。 */
const tokens = {
  redeem: async (token: string) => token,
  pruneExpired: async () => {},
  countActive: async () => 0,
} as unknown as AdminTokenRepository;

let forms: FormService;
let feedback: FeedbackService;
let app: ReturnType<typeof buildAdminApiServer>["app"];
let code: string;

beforeEach(() => {
  forms = new FormService({
    sender: { sendToGroup: async () => ({ ok: true, detail: "", mode: "markdown" }) },
    audit: auditLog,
  });
  feedback = new FeedbackService({ permissions, identityMap, audit: auditLog });
  ({ code } = forms.createFromText("g1", "登记 | 姓名", "admin"));
  forms.submit(forms.find(code)!, "member", [{ question: "姓名", answer: "甲某" }]);
  feedback.setEnabled("g1", true, "admin");
  feedback.setEnabled("g2", true, "root");
  feedback.submit({
    groupId: "g1",
    userId: "member",
    kind: "report",
    targetQq: "10002",
    content: "反复发广告",
  });
  const backend = createAdminApiBackend({
    permissions,
    auditLog,
    joinAudit,
    joinApproval,
    configStore,
    activity: new ActivityService(),
    activityExport: new ActivityExportService({ profiles: { get: () => undefined } }),
    forms,
    feedback,
  });
  ({ app } = buildAdminApiServer({
    config: CONFIG,
    tokens,
    version: "test",
    readers: backend,
    writers: backend,
    readAccessOf: (userId) => backend.permissionsOf(userId),
  }));
});
afterEach(() => app.close());

async function as(userId: string) {
  const login = await app.inject({
    method: "POST",
    url: "/auth/token",
    headers: { "x-admin-request": "1" },
    payload: { token: userId },
  });
  const cookie = String(login.headers["set-cookie"]).split(";")[0] ?? "";
  return (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
    app.inject({
      method,
      url,
      headers: { cookie, "x-admin-request": "1" },
      ...(payload ? { payload } : {}),
    });
}

describe("收集表接口", () => {
  it("审核员无法查看列表和内容，也导不出", async () => {
    const call = await as("mod");
    for (const url of [
      "/api/forms?group=g1",
      `/api/forms/${code}`,
      `/api/forms/${code}/export.csv`,
    ]) {
      const response = await call("GET", url);
      expect(response.statusCode, url).toBe(403);
      expect(response.body).not.toContain("甲某");
    }
  });

  it("群管理员能看本群；不带群时要求选群", async () => {
    const call = await as("admin");
    expect((await call("GET", "/api/forms")).statusCode).toBe(400);
    const list = await call("GET", "/api/forms?group=g1");
    expect(list.json().items).toMatchObject([{ code: `#${code}`, count: 1 }]);
    expect(list.body).not.toContain("甲某");
    // 编号带不带 # 都认
    const detail = await call("GET", `/api/forms/%23${code}`);
    expect(detail.json().submissions[0].answers).toEqual(["甲某"]);
  });

  it("新建：截止时间写错回 400，敏感题目回 400", async () => {
    const call = await as("admin");
    const body = { group: "g1", title: "登记", questions: "姓名" };
    expect((await call("POST", "/api/forms", { ...body, endsAt: "明天" })).statusCode).toBe(400);
    const endsAt = new Date(Date.now() + 86_400_000).toISOString();
    const refused = await call("POST", "/api/forms", { ...body, questions: "身份证号", endsAt });
    expect(refused.statusCode).toBe(400);
    expect(refused.json().message).toContain("身份证");
    expect((await call("POST", "/api/forms", { ...body, endsAt })).json().ok).toBe(true);
    expect((await call("DELETE", `/api/forms/${code}`)).json().ok).toBe(true);
    expect((await call("GET", `/api/forms/${code}`)).statusCode).toBe(404);
  });
});

describe("举报与意见接口", () => {
  it("被举报的审核员无法获取这一条，也无法查看其他群开没开", async () => {
    const call = await as("mod");
    const view = (await call("GET", "/api/feedback?group=g1")).json();
    expect(view).toEqual({ items: [], pendingCount: 0, enabledGroups: ["g1"] });
    expect((await call("GET", "/api/feedback?group=g2")).statusCode).toBe(403);
    expect((await call("GET", "/api/feedback")).statusCode).toBe(400);
    const [ticket] = feedback.list();
    const decided = await call("POST", `/api/feedback/${ticket!.code}/done`, {});
    expect(decided.statusCode).toBe(404);
    expect(feedback.list()[0]?.status).toBe("pending");
  });

  it("全局超管查看全部并处理；处理过的再处理回 409", async () => {
    const call = await as("root");
    const [item] = (await call("GET", "/api/feedback?status=pending")).json().items;
    expect(item).toMatchObject({ targetQq: "10002", submitter: { officialId: "member" } });
    const url = `/api/feedback/${encodeURIComponent(item.code)}/dismiss`;
    expect((await call("POST", url, { note: "查过了" })).json().feedback).toMatchObject({
      status: "dismissed",
      note: "查过了",
    });
    expect((await call("POST", url, {})).statusCode).toBe(409);
  });

  it("成员进不来", async () => {
    const call = await as("member");
    expect((await call("GET", "/api/feedback?group=g1")).statusCode).toBe(401);
  });
});
