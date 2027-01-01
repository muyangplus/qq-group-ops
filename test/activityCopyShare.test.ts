import { describe, expect, it } from "vitest";

import { handleOfficialEvent } from "../src/app/boot/officialEvents.js";
import { createRuntime } from "../src/app/runtime.js";
import type { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { QQOfficialClient } from "../src/infra/qq/qqOfficialClient.js";
import { loadSettings } from "../src/kernel/config.js";
import { ActivityStatus } from "../src/kernel/enums.js";
import { activityCallbackCard } from "../src/modules/activity/activityCommands.js";
import { sharedActivityCode } from "../src/modules/activity/activityShare.js";
import { parseQuestions } from "../src/modules/activity/activitySignupForm.js";

async function harness() {
  const runtime = createRuntime(loadSettings({ DATABASE_URL: "memory", ADMIN_USER_IDS: "root" }));
  await runtime.load();
  runtime.seedSuperAdminNotifications();
  runtime.permissions.grantGroupAdmin("g1", "admin");
  const { activity } = runtime;
  const { activityId } = activity.createActivity({
    groupId: "g1",
    title: "周例会",
    createdBy: "poster",
    description: "每周一次",
    capacity: 20,
    allowYears: ["22"],
  });
  activity.bindGroup(activityId, "g2");
  activity.unbindGroup(activityId, "g1");
  activity.updateActivity(activityId, {
    questions: parseQuestions("组别=A组/B组"),
    startAt: new Date(Date.now() + 3_600_000),
    closeAt: new Date(Date.now() + 1_800_000),
    remindBeforeMinutes: 30,
  });
  activity.openActivity(activityId);
  activity.register({ activityId, userId: "u1", displayName: "甲" });
  const source = activity.getActivity(activityId);
  return {
    runtime,
    activity,
    source,
    sent: (runtime.api as FakeQQOfficialAPI).sentPrivateMessages,
    click: (action: string, userId: string) =>
      activityCallbackCard(runtime.commandService.context, action, [`#${source.code}`], userId),
  };
}

describe("复制活动", () => {
  it("带走内容、限制、问题、绑定群和提醒设置，不带报名和时间", async () => {
    const { activity, source, click } = await harness();
    const card = await click("copy", "admin");
    expect(card?.ok).toBe(true);
    const copy = activity
      .listAllActivities()
      .find(({ activityId }) => activityId !== source.activityId)!;
    expect(copy).toMatchObject({
      title: "周例会",
      description: "每周一次",
      capacity: 20,
      allowYears: ["22"],
      status: ActivityStatus.Draft,
      createdBy: "admin",
      questions: source.questions,
      remindBeforeMinutes: 30,
      heldSlots: 0,
    });
    expect(copy.code).not.toBe(source.code);
    expect(copy.startAt).toBeUndefined();
    expect(copy.closeAt).toBeUndefined();
    expect(activity.listBoundGroups(copy.activityId)).toEqual(["g2"]);
    expect(activity.countRegistrations(copy.activityId)).toBe(0);
    expect(card?.rich?.markdown).toContain(`#${copy.code}`);
  });

  it("只是原活动的发布者、不是群管理员：不能复制", async () => {
    const { activity, click } = await harness();
    expect((await click("copy", "poster"))?.ok).toBe(false);
    expect((await click("copy", "u1"))?.ok).toBe(false);
    expect(activity.listAllActivities()).toHaveLength(1);
  });
});

describe("活动分享链接", () => {
  it("管理者拿到带短码的链接；普通成员和已取消的活动无法获取", async () => {
    const { activity, source, click } = await harness();
    expect((await click("share", "admin"))?.rich?.markdown).toContain(
      `activity-${source.code}`,
    );
    expect((await click("share", "u1"))?.ok).toBe(false);
    activity.cancelActivity(source.activityId);
    expect((await click("share", "admin"))?.ok).toBe(false);
  });

  it("从链接加好友：两种事件名都私信活动卡片，不再通知超管", async () => {
    for (const eventType of ["FRIEND_ADD", "C2C_FRIEND_ADD"]) {
      const { runtime, source, sent } = await harness();
      await handleOfficialEvent(runtime, {
        eventType,
        payload: { openid: "new", scene: 2003, scene_param: `activity-${source.code}` },
      });
      expect(sent.map((message) => message.userOpenid)).toEqual(["new"]);
      expect(sent[0]?.markdown).toContain("周例会");
      expect(JSON.stringify(sent[0])).toContain("cb:activity:join");
    }
  });

  it("草稿不透露内容；没有该活动时按普通加好友通知超管", async () => {
    const { runtime, activity, sent } = await harness();
    const draft = activity.createActivity({ groupId: "g1", title: "秘密", createdBy: "admin" });
    const emit = (param: string) =>
      handleOfficialEvent(runtime, {
        eventType: "FRIEND_ADD",
        payload: { openid: "new", scene_param: param },
      });
    await emit(`activity-${draft.code}`);
    expect(sent.at(-1)?.markdown).toContain("尚未开放报名");
    expect(sent.at(-1)?.markdown).not.toContain("秘密");
    await emit("activity-ZZZZZZ");
    expect(sent.at(-1)?.userOpenid).toBe("root");
  });

  it("只认自己生成的格式", () => {
    expect(sharedActivityCode("FRIEND_ADD", { scene_param: "activity-A7K2Q9" })).toBe("A7K2Q9");
    for (const scene_param of ["", "A7K2Q9", "activity-A7K2Q9/../x", 5, undefined]) {
      expect(sharedActivityCode("FRIEND_ADD", { scene_param })).toBeUndefined();
    }
    expect(sharedActivityCode("GROUP_ADD_ROBOT", { scene_param: "activity-A7K2Q9" })).toBeUndefined();
  });

  it("按官方接口要链接；回应里没有网址时报错", async () => {
    const calls: unknown[] = [];
    const client = (jsonData: unknown) =>
      new QQOfficialClient("app", "secret", {
        token: "tok",
        transport: {
          request: async (method, url, _headers, json) => {
            calls.push({ method, url, json });
            return { statusCode: 200, jsonData, text: "" };
          },
          aclose: async () => undefined,
        },
      });
    expect(
      await client({ data: { url: "https://qun.qq.com/x" } }).createShareLink("activity-A7K2Q9"),
    ).toBe("https://qun.qq.com/x");
    expect(calls).toEqual([
      {
        method: "POST",
        url: "https://api.bot.qq.com/v2/generate_url_link",
        json: { callback_data: "activity-A7K2Q9" },
      },
    ]);
    await expect(client({}).createShareLink("activity-A7K2Q9")).rejects.toThrow();
  });
});
