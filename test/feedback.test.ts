import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAdminApiBackend } from "../src/adminApi/backend.js";
import { CommandService } from "../src/app/commandService.js";
import { CallbackRouter } from "../src/bot/callbackRouter.js";
import { RichMessageSender } from "../src/bot/richMessages.js";
import { WriteQueue } from "../src/infra/db/writeQueue.js";
import { ActivityService } from "../src/modules/activity/activity.js";
import { ActivityExportService } from "../src/modules/activity/activityExport.js";
import type { FeedbackTicket } from "../src/modules/feedback/feedback.js";
import { SqlFeedbackRepository } from "../src/modules/feedback/feedbackRepository.js";
import { FeedbackService } from "../src/modules/feedback/feedbackService.js";
import { SqlIdentityBindingRepository } from "../src/modules/identity/identityBindingRepository.js";
import { MemberChangeService } from "../src/modules/join/memberChanges.js";
import { SqlPrivacyRepository } from "../src/modules/privacy/privacyRepository.js";
import { SqlGroupSettingsRepository } from "../src/modules/rules/groupSettingsRepository.js";
import type { Queryable } from "../src/infra/db/queryable.js";
import {
  api,
  auditLog,
  configStore,
  identityMap,
  joinApproval,
  joinAudit,
  joinSync,
  notifications,
  permissions,
  privateText,
} from "./helpers/commandHarness.js";
import { TEST_DATABASES } from "./helpers/testDatabases.js";

const DAY_MS = 86_400_000;
const CONTENT = "在群里反复发广告链接";

let now: Date;
let feedback: FeedbackService;
let memberChanges: MemberChangeService;
let service: CommandService;
let router: CallbackRouter;

function build(database?: Queryable, queue?: WriteQueue): void {
  const sender = new RichMessageSender(api);
  memberChanges = new MemberChangeService();
  feedback = new FeedbackService({
    repository: database && new SqlFeedbackRepository(database),
    settings: database && new SqlGroupSettingsRepository(database),
    queue,
    permissions,
    identityMap,
    memberChanges,
    joinAudit,
    notifications,
    audit: auditLog,
    now: () => now,
  });
  service = new CommandService({
    permissions,
    joinAudit,
    configStore,
    joinApproval,
    joinSync,
    auditLog,
    identityMap,
    notifications,
    feedback,
    richMessages: sender,
  });
  router = new CallbackRouter({
    api,
    sender,
    renderers: service.callbackRenderers(),
    deciders: service.callbackDeciders(),
  });
}

beforeEach(() => {
  now = new Date();
  build();
});

const open = () => feedback.setEnabled("g1", true, "admin");
const dm = (userId: string, text: string) =>
  service.handle(undefined, userId, text);

async function report(text = `/举报 10009 ${CONTENT}`): Promise<FeedbackTicket> {
  const result = await dm("u1", text);
  expect(result.ok, result.text).toBe(true);
  return feedback.submittedBy("u1")[0]!;
}

async function click(buttonData: string, userId: string, groupId?: string) {
  await router.handle({
    type: "interaction",
    interactionId: "i",
    interactionType: 11,
    groupId,
    userId,
    buttonData,
  });
}

const backend = () =>
  createAdminApiBackend({
    permissions,
    auditLog,
    joinAudit,
    joinApproval,
    configStore,
    activity: new ActivityService(),
    activityExport: new ActivityExportService({ profiles: { get: () => undefined } }),
    feedback,
  });

describe("举报和意见 · 开关", () => {
  it("默认关闭；只有群管理员能开关", async () => {
    expect((await dm("u1", `/举报 654321 ${CONTENT}`)).ok).toBe(false);
    expect((await service.handle("g1", "mod", "/report on")).text).toContain("权限不足");
    expect((await dm("u1", "/report on 654321")).text).toContain("权限不足");
    expect(feedback.isEnabled("g1")).toBe(false);

    expect((await dm("admin", "/report on")).ok).toBe(true);
    expect(feedback.isEnabled("g1")).toBe(true);
    await service.handle("g1", "admin", "/report off");
    expect(feedback.isEnabled("g1")).toBe(false);
  });
});

describe("举报和意见 · 提交", () => {
  beforeEach(open);

  it("私信提交，记下 QQ 号和经过，不处罚也不写进审计", async () => {
    const before = auditLog.all().length;
    const ticket = await report();
    expect(ticket).toMatchObject({
      groupId: "g1",
      kind: "report",
      targetQq: "10009",
      content: CONTENT,
      status: "pending",
    });
    expect(auditLog.all()).toHaveLength(before);
    expect(api.sentMessages).toHaveLength(0);
  });

  it("QQ 号可以不写；意见里的数字不当成 QQ 号", async () => {
    expect(await report(`/举报 ${CONTENT}`)).toMatchObject({ targetQq: "" });
    await dm("u2", "/意见 20260 年的活动可以早点通知");
    expect(feedback.submittedBy("u2")[0]).toMatchObject({
      kind: "suggestion",
      targetQq: "",
      content: "20260 年的活动可以早点通知",
    });
  });

  it("在群里发不收，也不重复内容", async () => {
    const result = await service.handle("g1", "mod", `/举报 10009 ${CONTENT}`);
    expect(result.ok).toBe(false);
    expect(result.text).not.toContain(CONTENT);
    expect(feedback.list()).toEqual([]);
  });

  it("开了多个群时按进群记录认；认不出来让本人写群号，不列出有哪些群", async () => {
    feedback.setEnabled("g2", true, "root");
    const unknown = await dm("u1", `/举报 ${CONTENT}`);
    expect(unknown.ok).toBe(false);
    expect(unknown.text).toContain("群号");
    expect(unknown.text).not.toContain("654321");

    memberChanges.recordJoin("g1", "u1", now);
    expect(await report()).toMatchObject({ groupId: "g1" });
    memberChanges.recordLeave("g1", "u1", new Date(now.getTime() + DAY_MS));
    expect((await dm("u1", `/举报 ${CONTENT}`)).ok).toBe(false);
    expect(await report(`/举报 654321 10009 ${CONTENT}`)).toMatchObject({
      groupId: "g1",
      targetQq: "10009",
    });
  });

  it("24 小时最多 5 条，撤回也算", async () => {
    for (let index = 0; index < 5; index += 1) {
      const { code } = await report();
      expect(feedback.withdraw(code, "u1")).toBe(true);
    }
    expect((await dm("u1", `/举报 ${CONTENT}`)).text).toContain("最多提交 5 条");
    now = new Date(now.getTime() + DAY_MS);
    expect((await dm("u1", `/举报 ${CONTENT}`)).ok).toBe(true);
  });

  it("太短、太长都不收", async () => {
    expect((await dm("u1", "/举报 10009 骂人")).ok).toBe(false);
    expect((await dm("u1", `/意见 ${"长".repeat(501)}`)).ok).toBe(false);
  });

  it("只能撤回自己还没处理的", async () => {
    const { code } = await report();
    await click(`cb:feedback:withdraw:${code}`, "u2");
    expect(feedback.list()).toHaveLength(1);
    await click(`cb:feedback:withdraw:${code}`, "u1");
    expect(feedback.list()).toEqual([]);
  });
});

describe("举报和意见 · 谁能看", () => {
  beforeEach(() => {
    open();
    for (const userId of ["mod", "admin"]) {
      notifications.subscribe(userId, "g1", "punish");
    }
  });

  it("提醒里没有内容、被举报人和提交人", async () => {
    await report();
    await vi.waitFor(() => expect(api.sentPrivateMessages).toHaveLength(2));
    const text = JSON.stringify(api.sentPrivateMessages);
    expect(text).toContain("有新的举报");
    expect(text).not.toContain(CONTENT);
    expect(text).not.toContain("10009");
    expect(text).not.toContain("u1");
  });

  it("审核员看不到提交人，群管理员能看到；成员看不到这一条", async () => {
    const { code } = await report();
    await vi.waitFor(() => expect(api.sentPrivateMessages).toHaveLength(2));
    await click(`cb:feedback:view:${code}`, "mod");
    expect(privateText("mod")).toContain(CONTENT);
    expect(privateText("mod")).not.toContain("提交人**");
    await click(`cb:feedback:view:${code}`, "admin");
    expect(privateText("admin")).toContain("**提交人**");
    await click(`cb:feedback:view:${code}`, "member");
    expect(privateText("member")).not.toContain(CONTENT);

    const [asMod] = (await backend().feedback!({ group: "g1", status: undefined, viewerId: "mod" })).items;
    expect(asMod?.submitter).toBeUndefined();
    expect(JSON.stringify(asMod)).not.toContain("u1");
    const [asAdmin] = (await backend().feedback!({ group: "g1", status: undefined, viewerId: "admin" })).items;
    expect(asAdmin?.submitter?.officialId).toBe("u1");
  });

  it("被举报的审核员收不到提醒，看不到，也处理不了", async () => {
    const { code } = await report(`/举报 10002 ${CONTENT}`);
    await vi.waitFor(() => expect(api.sentPrivateMessages).toHaveLength(1));
    expect(api.sentPrivateMessages[0]?.userOpenid).toBe("admin");

    await click(`cb:feedback:view:${code}`, "mod");
    expect(privateText("mod")).not.toContain(CONTENT);
    await click(`cb:feedback:done:${code}`, "mod");
    expect(feedback.list()[0]?.status).toBe("pending");
    const view = await backend().feedback!({ group: "g1", status: undefined, viewerId: "mod" });
    expect(view).toMatchObject({ items: [], pendingCount: 0 });
    await expect(
      backend().decideFeedback({ code, decision: "done", actorId: "mod" }),
    ).rejects.toThrow("没有这一条");
  });

  it("提交时没绑定、后来才绑定的，也看不到", async () => {
    await report(`/举报 10088 ${CONTENT}`);
    expect(feedback.listFor("mod")).toHaveLength(1);
    await identityMap.bindUser("mod", "10088");
    expect(feedback.listFor("mod")).toHaveLength(0);
  });

  it("群里伪造的按钮不回应", async () => {
    const { code } = await report();
    await click(`cb:feedback:view:${code}`, "admin", "g1");
    expect(api.sentMessages).toHaveLength(0);
  });
});

describe("举报和意见 · 处理", () => {
  beforeEach(open);

  it("处理一次，私信提交人但不写结果；审计只有编号", async () => {
    const { code } = await report();
    await backend().decideFeedback({ code, decision: "dismissed", note: "查无此事", actorId: "mod" });
    await vi.waitFor(() => expect(privateText("u1")).toContain("处理完了"));
    expect(privateText("u1")).not.toMatch(/查无此事|不处理/u);

    const entry = auditLog.all().at(-1)!;
    expect(entry).toMatchObject({ action: "feedback_decide", actorId: "mod" });
    expect(JSON.stringify(entry)).not.toMatch(/u1|10009|广告|查无此事/u);
    await expect(
      backend().decideFeedback({ code, decision: "done", actorId: "admin" }),
    ).rejects.toThrow("已经处理过");
  });

  it("后台开关要群管理员", async () => {
    await expect(
      backend().setFeedbackBox({ groupId: "g1", enabled: false, actorId: "mod" }),
    ).rejects.toThrow("权限不足");
    await backend().setFeedbackBox({ groupId: "g1", enabled: false, actorId: "admin" });
    expect(feedback.isEnabled("g1")).toBe(false);
  });
});

for (const { name, create } of TEST_DATABASES) {
  describe(`举报和意见持久化 · ${name}`, () => {
    let database: Awaited<ReturnType<typeof create>>;
    beforeEach(async () => {
      database = await create();
    });
    afterEach(() => database.cleanup());

    it("重启后开关和内容都在；处理完的过期清掉，待处理的留着", async () => {
      const queue = new WriteQueue();
      build(database.queryable, queue);
      open();
      const done = await report();
      feedback.decide(done, "mod", "done", "已警告");
      await report(`/举报 ${CONTENT}`);
      await queue.flush();

      const queryable = await database.restart();
      build(queryable, queue);
      await feedback.load();
      expect(feedback.isEnabled("g1")).toBe(true);
      expect(feedback.findFor("admin", done.code)).toMatchObject({
        status: "done",
        note: "已警告",
        targetQq: "10009",
      });

      expect(await feedback.pruneOlderThan(new Date(now.getTime() + 1))).toBe(1);
      const left = await new SqlFeedbackRepository(queryable).findAll();
      expect(left.map(({ status }) => status)).toEqual(["pending"]);
      expect(queue.failures).toBe(0);
    });

    it("匿名化提交人清掉内容，匿名化被举报人清掉 QQ 号；导出不告诉他是谁举报的", async () => {
      const queue = new WriteQueue();
      build(database.queryable, queue);
      open();
      await new SqlIdentityBindingRepository(database.queryable).bind(
        "user",
        "u9",
        "10009",
      );
      await report();
      await queue.flush();

      const repository = new SqlFeedbackRepository(database.queryable);
      const privacy = new SqlPrivacyRepository(database.queryable);
      expect((await privacy.scan("u9")).feedbackTargets).toBe(1);
      expect(JSON.stringify(await privacy.collect("u9"))).not.toMatch(/"u1"|广告/u);
      await privacy.anonymize("u9", "anon-9");
      expect(await repository.findAll()).toMatchObject([
        { userId: "u1", targetQq: "", targetUserId: "anon-9", content: CONTENT },
      ]);

      expect((await privacy.scan("u1")).feedback).toBe(1);
      await privacy.anonymize("u1", "anon-1");
      expect(await repository.findAll()).toMatchObject([
        { userId: "anon-1", content: "" },
      ]);
    });
  });
}
