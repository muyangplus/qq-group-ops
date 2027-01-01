import { beforeEach, describe, expect, it } from "vitest";

import { CommandService } from "../src/app/commandService.js";
import { activityCallbackCard } from "../src/modules/activity/activityCommands.js";
import { RichMessageSender } from "../src/bot/richMessages.js";
import { WriteQueue } from "../src/infra/db/writeQueue.js";
import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { ActivityService } from "../src/modules/activity/activity.js";
import { SqlActivityAnswerRepository } from "../src/modules/activity/activityAnswerRepository.js";
import { ActivityExportService } from "../src/modules/activity/activityExport.js";
import { SqlActivityRepository } from "../src/modules/activity/activityRepository.js";
import { SqlActivitySettingsRepository } from "../src/modules/activity/activitySettingsRepository.js";
import { SqlActivityWaitlistRepository } from "../src/modules/activity/activityWaitlistRepository.js";
import {
  checkAnswer,
  formatQuestions,
  parseQuestions,
  questionsVersion,
  SignupDrafts,
} from "../src/modules/activity/activitySignupForm.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { DisplayNameService } from "../src/modules/identity/displayNames.js";
import { IdentityMapService } from "../src/modules/identity/identityMap.js";
import { ShortCodeService } from "../src/modules/identity/shortCodes.js";
import { JoinApprovalService } from "../src/modules/join/joinApproval.js";
import { JoinAuditService } from "../src/modules/join/joinAudit.js";
import { JoinRequestSyncService } from "../src/modules/join/joinAuditSync.js";
import { PermissionService } from "../src/modules/permissions/permissions.js";
import { SqlPrivacyRepository } from "../src/modules/privacy/privacyRepository.js";
import { MemberRoster } from "../src/modules/profile/memberRoster.js";
import { UserProfileService } from "../src/modules/profile/userProfiles.js";
import { GroupConfigStore } from "../src/modules/rules/groupConfig.js";
import { TEST_DATABASES } from "./helpers/testDatabases.js";

const QUESTIONS = "组别=A组/B组；尺码；备注（选填）";

describe("附加问题的写法", () => {
  it("解析后能原样还原", () => {
    const questions = parseQuestions(" 组别 = A组 / B组 ; 尺码\n备注(选填)；忌口（选填）=辣/海鲜 ");
    expect(questions).toEqual([
      { label: "组别", options: ["A组", "B组"], optional: false },
      { label: "尺码", options: [], optional: false },
      { label: "备注", options: [], optional: true },
      { label: "忌口", options: ["辣", "海鲜"], optional: true },
    ]);
    expect(parseQuestions(formatQuestions(questions))).toEqual(questions);
  });

  it.each([
    ["；", "请至少填写一道题"],
    ["一；二；三；四；五；六", "最多 5 道题"],
    ["组别；组别", "题目不能重复"],
    ["组别=A", "至少需要两个选项"],
    ["组别=A/A", "选项不能重复"],
    ["组别=一二三四五六七八九十一/B", "选项最多 10 个字"],
    ["=A/B", "题目不能为空"],
    [`组别=${Array.from({ length: 5 }, (_, i) => `很长的选项名字${i}`).join("/")}`, "选项过多"],
  ])("拒绝 %s", (value, message) => {
    expect(() => parseQuestions(value)).toThrow(message);
  });

  it("答案按题目校验", () => {
    const [group, size, note] = parseQuestions(QUESTIONS);
    expect(checkAnswer(group!, " a组 ")).toBe("A组");
    expect(() => checkAnswer(group!, "C组")).toThrow("仅可选：A组、B组");
    expect(() => checkAnswer(size!, "  ")).toThrow("必须填写");
    expect(() => checkAnswer(size!, "长".repeat(51))).toThrow("最多 50 个字");
    expect(checkAnswer(note!, "")).toBe("");
  });

  it("没交的答案 30 分钟后丢弃", () => {
    let now = 0;
    const drafts = new SignupDrafts(() => now);
    drafts.set("a", "u", "组别", "A组");
    now = 29 * 60_000;
    expect(drafts.get("a", "u").get("组别")).toBe("A组");
    now = 31 * 60_000;
    expect(drafts.get("a", "u").size).toBe(0);
  });
});

describe("带附加问题的报名", () => {
  let api: FakeQQOfficialAPI;
  let activity: ActivityService;
  let service: CommandService;
  let click: (userId: string, groupId: string | undefined, ...args: string[]) => Promise<string>;

  beforeEach(async () => {
    api = new FakeQQOfficialAPI();
    const auditLog = new AuditLogStore();
    const configStore = new GroupConfigStore({ groupId: "__default__" });
    const joinAudit = new JoinAuditService(auditLog);
    const identityMap = new IdentityMapService();
    identityMap.bindUser("admin", "10003");
    identityMap.bindUser("member", "10001");
    identityMap.bindUser("other", "10002");
    identityMap.bindGroup("g1", "654321");
    const permissions = new PermissionService({
      superAdminIds: new Set(["root"]),
      groupAdminIds: new Map([["g1", new Set(["admin"])]]),
    });
    const userProfiles = new UserProfileService();
    userProfiles.setRoster(
      MemberRoster.fromIndex({
        classes: ["材化2211"],
        majors: ["材料化学"],
        classInfo: { 材化2211: { major: "材料化学", college: "化学学院", year: "2022" } },
      }),
    );
    activity = new ActivityService(undefined, undefined, undefined, {
      generateCode: () => "ACT001",
    });
    service = new CommandService({
      permissions,
      joinAudit,
      configStore,
      joinApproval: new JoinApprovalService(api, joinAudit, configStore),
      joinSync: new JoinRequestSyncService(api, joinAudit, { minIntervalMs: 0 }),
      auditLog,
      identityMap,
      display: new DisplayNameService(identityMap, new ShortCodeService()),
      userProfiles,
      activity,
      cardSender: new RichMessageSender(api),
    });
    for (const [userId, name, id] of [
      ["member", "小明", "22123456789"],
      ["other", "小红", "22123456780"],
    ] as const) {
      await service.handle(undefined, userId, `/profile set name ${name}`);
      await service.handle(undefined, userId, `/profile set id ${id}`);
      await service.handle(undefined, userId, "/profile set class 材化2211");
    }
    await service.handle("g1", "admin", "/activity create 迎新晚会");
    const set = await service.handle("g1", "admin", `/activity set #ACT001 questions ${QUESTIONS}`);
    expect(set.text).toContain("附加问题");
    activity.openActivity(activity.findByCode("ACT001")!.activityId);
    api.sentPrivateMessages.length = 0;
    click = async (userId, groupId, action = "", ...args) => {
      const card = await activityCallbackCard(service.context, action, args, userId, groupId);
      return card?.rich?.markdown ?? "";
    };
  });

  const id = (): string => activity.findByCode("ACT001")!.activityId;
  const version = (): string => questionsVersion(activity.findByCode("ACT001")!.questions!);
  const lastPrivate = (): string => String(api.sentPrivateMessages.at(-1)?.markdown ?? "");

  it("群内点报名：题目私信给本人，群内不出现；答完才报名", async () => {
    expect(await click("member", "g1", "join", "#ACT001")).toBe("");
    expect(lastPrivate()).toContain("报名问题 1 / 3");
    expect(api.sentMessages).toHaveLength(0);
    expect(activity.countRegistrations(id())).toBe(0);

    expect(await click("member", undefined, "answer", "#ACT001", version(), "0", "1")).toContain(
      "报名问题 2 / 3",
    );
    const third = await service.handle(undefined, "member", "/activity answer #ACT001 2 XL 加长");
    expect(third.text).toContain("报名问题 3 / 3");
    const done = await click("member", undefined, "answer", "#ACT001", version(), "2", "skip");
    expect(done).toContain("报名成功");
    expect(done).toContain("**组别**：B组");
    expect(activity.answersOf(id()).get("member")).toEqual([
      { question: "组别", answer: "B组" },
      { question: "尺码", answer: "XL 加长" },
      { question: "备注", answer: "" },
    ]);
    expect(activity.signupDrafts.get(id(), "member").size).toBe(0);
  });

  it("一条指令写完全部答案", async () => {
    const wrong = await service.handle(undefined, "member", "/activity join #ACT001 C组 | L");
    expect(wrong.ok).toBe(false);
    expect(wrong.text).toContain("仅可选");
    const extra = await service.handle(undefined, "member", "/activity join #ACT001 A组|L|无|多");
    expect(extra.text).toContain("共 3 道题");
    const done = await service.handle(undefined, "member", "/activity join #ACT001 A组 | L | ");
    expect(done.text).toContain("报名成功");
    expect(activity.findRegistration(id(), "member")?.note).toBe("");
  });

  it("答案不合格：重新问同一题并说明原因", async () => {
    const reply = await service.handle(undefined, "member", "/activity answer #ACT001 1 C组");
    expect(reply.ok).toBe(false);
    expect(reply.text).toContain("仅可选");
    expect(reply.text).toContain("报名问题 1 / 3");
  });

  it("题目改过之后，旧按钮的答案不算数", async () => {
    const old = version();
    await service.handle("g1", "admin", "/activity set #ACT001 questions 组别=红队/蓝队");
    expect(await click("member", undefined, "answer", "#ACT001", old, "0", "0")).toContain(
      "报名问题 1 / 1",
    );
    expect(activity.countRegistrations(id())).toBe(0);
  });

  it("不能报名时先说明，不让人白答题", async () => {
    activity.closeActivity(id());
    expect(await click("member", undefined, "join", "#ACT001")).toContain("未开放报名");
  });

  it("候补转正保留答案，取消报名删除答案", async () => {
    await service.handle("g1", "admin", "/activity set #ACT001 capacity 1");
    await service.handle("g1", "admin", "/activity set #ACT001 waitlistPromotion auto");
    await service.handle(undefined, "member", "/activity join #ACT001 A组|L|");
    await service.handle(undefined, "other", "/activity join #ACT001 B组|S|");
    expect(activity.waitlistPosition(id(), "other")).toBe(1);
    await service.handle(undefined, "member", "/activity quit #ACT001");
    expect(activity.findRegistration(id(), "other")).toBeDefined();
    expect([...activity.answersOf(id()).keys()]).toEqual(["other"]);
  });

  it("导出：每题一列，改过的题不丢，脱敏时清空，公式按文字显示", async () => {
    await service.handle(undefined, "member", "/activity join #ACT001 A组 | =1+1 | ");
    await service.handle("g1", "admin", "/activity set #ACT001 questions 组别=A组/B组；餐食");
    const current = activity.findByCode("ACT001")!;
    const input = {
      activity: current,
      registrations: activity.listRegistrations(current.activityId),
      answers: activity.answersOf(current.activityId),
      operatorId: "admin",
    };
    const exporter = new ActivityExportService();
    expect(exporter.buildCsv(input)).toBe(
      "序号,姓名,学号,班级,学院,备注,候补,组别,餐食,尺码,备注\n1,小明,,,,,,A组,,'=1+1,\n",
    );
    // 姓名也是报名人自己填的
    const [first] = input.registrations;
    expect(
      exporter.buildCsv({
        ...input,
        registrations: [{ ...first!, displayName: "=1+1" }],
      }),
    ).toContain("\n1,'=1+1,");
    const masked = exporter.buildCsv({ ...input, maskPii: true });
    expect(masked).toContain("组别,餐食,尺码");
    expect(masked).not.toContain("A组");
  });
});

for (const { name, create } of TEST_DATABASES) {
  it(`题目与答案重启后还在，匿名化时清空（${name}）`, async () => {
    const database = await create();
    try {
      const db = database.queryable;
      const build = (): ActivityService =>
        new ActivityService(new SqlActivityRepository(db), new WriteQueue(), undefined, {
          settingsRepository: new SqlActivitySettingsRepository(db),
          waitlistRepository: new SqlActivityWaitlistRepository(db),
          answerRepository: new SqlActivityAnswerRepository(db),
        });
      const first = build();
      const { activityId } = first.createActivity({ groupId: "g1", title: "晚会", createdBy: "a" });
      first.updateActivity(activityId, { questions: parseQuestions(QUESTIONS) });
      first.openActivity(activityId);
      for (const userId of ["u1", "u2"]) {
        first.joinActivity({
          activityId,
          userId,
          answers: [{ question: "组别", answer: "A组" }],
        });
      }
      first.cancelRegistration(first.findRegistration(activityId, "u2")!.registrationId, "u2");
      await first.flush();

      const second = build();
      await second.load();
      expect(formatQuestions(second.getActivity(activityId).questions!)).toBe(QUESTIONS);
      expect([...second.answersOf(activityId)]).toEqual([
        ["u1", [{ question: "组别", answer: "A组" }]],
      ]);

      const privacy = new SqlPrivacyRepository(db);
      expect((await privacy.scan("u1")).activityAnswers).toBe(1);
      expect(JSON.stringify(await privacy.collect("u1"))).toContain("A组");
      await privacy.anonymize("u1", "anon:x");
      await second.load();
      expect([...second.answersOf(activityId)]).toEqual([["anon:x", []]]);

      second.updateActivity(activityId, { questions: undefined });
      await second.flush();
      await first.load();
      expect(first.getActivity(activityId).questions).toBeUndefined();
    } finally {
      await database.cleanup();
    }
  });
}
