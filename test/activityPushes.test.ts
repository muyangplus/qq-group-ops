import { beforeEach, describe, expect, it } from "vitest";

import { CommandService } from "../src/app/commandService.js";
import { RichMessageSender } from "../src/bot/richMessages.js";
import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { ActivityService } from "../src/modules/activity/activity.js";
import { ActivityNotificationService } from "../src/modules/activity/activityNotifications.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { JoinApprovalService } from "../src/modules/join/joinApproval.js";
import { JoinAuditService } from "../src/modules/join/joinAudit.js";
import { JoinRequestSyncService } from "../src/modules/join/joinAuditSync.js";
import { NotificationService } from "../src/modules/notifications/notifications.js";
import { PermissionService } from "../src/modules/permissions/permissions.js";
import { MemberRoster } from "../src/modules/profile/memberRoster.js";
import { UserProfileService } from "../src/modules/profile/userProfiles.js";
import { GroupConfigStore } from "../src/modules/rules/groupConfig.js";

/** 报名 / 递补触发的私信：发起人的「报名通知」，以及改成自动递补后的通知。 */
describe("activity signup and promotion pushes", () => {
  let api: FakeQQOfficialAPI;
  let service: CommandService;
  let activity: ActivityService;

  beforeEach(async () => {
    api = new FakeQQOfficialAPI();
    const auditLog = new AuditLogStore();
    const permissions = new PermissionService({
      superAdminIds: new Set(["root"]),
      groupAdminIds: new Map([["g1", new Set(["admin"])]]),
    });
    const configStore = new GroupConfigStore();
    const joinAudit = new JoinAuditService(auditLog);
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
    const sender = new RichMessageSender(api);
    service = new CommandService({
      permissions,
      joinAudit,
      configStore,
      joinApproval: new JoinApprovalService(api, joinAudit, configStore),
      joinSync: new JoinRequestSyncService(api, joinAudit, { minIntervalMs: 0 }),
      auditLog,
      userProfiles,
      activity,
      activityNotifications: new ActivityNotificationService(
        new NotificationService(api, permissions, { sender }),
      ),
      cardSender: sender,
    });
    for (const [index, userId] of ["admin", "u1", "u2", "u3", "u4", "u5"].entries()) {
      await service.handle(undefined, userId, `/profile set name 同学${index}`);
      await service.handle(undefined, userId, `/profile set id ${22_000_000_000 + index}`);
      await service.handle(undefined, userId, "/profile set class 材化2211");
    }
    await service.handle("g1", "admin", "/activity create 迎新晚会");
    await service.handle("g1", "admin", "/activity open #ACT001");
    api.sentPrivateMessages.length = 0;
  });

  const cards = (title: string) =>
    api.sentPrivateMessages
      .filter((message) => String(message.markdown).includes(`## ${title}`))
      .map((message) => ({
        userId: message.userOpenid,
        markdown: String(message.markdown),
      }));
  const run = async (userId: string, text: string) => {
    const result = await service.handle("g1", userId, text);
    // 通知不阻塞回复，等它发完
    await new Promise((resolve) => setImmediate(resolve));
    return result;
  };

  it("DMs the creator for every new signup, beyond the daily limit", async () => {
    await run("admin", "/activity set #ACT001 notifyCreator on");
    await run("admin", "/activity set #ACT001 capacity 4");
    for (const userId of ["u1", "u2", "u3", "u4", "u5"]) {
      await run(userId, "/activity join #ACT001");
    }

    const notices = cards("有人报名");
    expect(notices.map((card) => card.userId)).toEqual(Array(5).fill("admin"));
    expect(notices[0]?.markdown).toContain("同学1");
    expect(notices[0]?.markdown).toContain("报名成功 · 当前 1 / 4");
    expect(notices[4]?.markdown).toContain("进入候补 · 第 1 位");
    // 群里不能出现报名人
    expect(api.sentMessages.some((message) => String(message.markdown).includes("同学"))).toBe(
      false,
    );

    // 同一个人取消后再报名不重复通知
    await run("u1", "/activity quit #ACT001");
    await run("u1", "/activity join #ACT001");
    expect(cards("有人报名")).toHaveLength(5);
  });

  it("stays quiet when the switch is off or the creator signs up", async () => {
    await run("u1", "/activity join #ACT001");
    await run("admin", "/activity set #ACT001 notifyCreator on");
    await run("admin", "/activity join #ACT001");
    expect(cards("有人报名")).toEqual([]);
  });

  it("switching to auto promotion fills every held slot and DMs each person", async () => {
    await run("admin", "/activity set #ACT001 capacity 2");
    for (const userId of ["u1", "u2", "u3", "u4", "u5"]) {
      await run(userId, "/activity join #ACT001");
    }
    await run("u1", "/activity quit #ACT001");
    await run("u2", "/activity quit #ACT001");
    const { activityId } = activity.requireByCode("ACT001");
    expect(activity.heldSlots(activityId)).toBe(2);

    const result = await run("admin", "/activity set #ACT001 waitlistPromotion auto");

    expect(result.ok).toBe(true);
    expect(activity.heldSlots(activityId)).toBe(0);
    expect(activity.listRegistrations(activityId).map((item) => item.userId)).toEqual([
      "u3",
      "u4",
    ]);
    expect(activity.listWaitlist(activityId).map((item) => item.userId)).toEqual(["u5"]);
    expect(cards("候补递补成功").map((card) => card.userId)).toEqual(["u3", "u4"]);
  });
});
