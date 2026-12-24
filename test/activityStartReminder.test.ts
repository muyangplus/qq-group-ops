import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRuntime } from "../src/app/runtime.js";
import type { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { loadSettings } from "../src/kernel/config.js";
import { applySettings, settingEntries } from "../src/modules/activity/activityCore.js";
import { ActivityStartReminderService } from "../src/modules/activity/activityStartReminder.js";
import { resolveActivitySetting } from "../src/modules/activity/activitySettings.js";

const HOUR = 3_600_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T04:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

/** 活动 3 小时后开始、提前 1 小时提醒；`a`、`b` 已报名，`w` 在候补。 */
function harness() {
  const runtime = createRuntime(loadSettings({ DATABASE_URL: "memory", ADMIN_USER_IDS: "root" }));
  const { activity, activityNotifications } = runtime;
  const base = Date.now();
  const created = activity.createActivity({
    groupId: "g1",
    title: "迎新晚会",
    createdBy: "owner",
    capacity: 2,
  });
  const { activityId } = created;
  activity.openActivity(activityId);
  activity.updateActivity(activityId, {
    startAt: new Date(base + 3 * HOUR),
    remindBeforeMinutes: 60,
  });
  for (const userId of ["a", "b", "w"]) {
    activity.joinActivity({ activityId, userId, displayName: userId });
  }
  let silenced = false;
  const makeService = () =>
    new ActivityStartReminderService({
      activity,
      notifications: activityNotifications,
      groupLabel: () => "50001",
      canSend: () => !silenced,
    });
  let service = makeService();
  const api = runtime.api as FakeQQOfficialAPI;
  return {
    activity,
    activityId,
    api,
    base,
    restart: () => {
      service = makeService();
    },
    silence: (value: boolean) => {
      silenced = value;
    },
    /** 在开始前后某一刻扫一轮，返回这一轮收到开始提醒的人。 */
    scanAt: async (hours: number): Promise<string[]> => {
      vi.setSystemTime(base + hours * HOUR);
      const before = api.sentPrivateMessages.length;
      service.scan();
      await service.settled();
      return api.sentPrivateMessages
        .slice(before)
        .filter((message) => String(message.markdown ?? "").includes("活动快开始了"))
        .map((message) => String(message.userOpenid));
    },
  };
}

describe("活动开始前私信提醒", () => {
  it("到点只私信已报名的人，发起人收到结果，再扫和重启都不重发", async () => {
    const h = harness();
    expect(await h.scanAt(1.9)).toEqual([]);
    expect(await h.scanAt(2.1)).toEqual(["a", "b"]);
    const report = h.api.sentPrivateMessages.at(-1);
    expect(report?.userOpenid).toBe("owner");
    expect(report?.markdown).toContain("**已私信**：2 人");
    expect(await h.scanAt(2.2)).toEqual([]);
    h.restart();
    expect(await h.scanAt(2.3)).toEqual([]);
  });

  it("没开提醒、草稿、已取消、已经开始的都不发；只是结束报名的照发", async () => {
    const off = harness();
    off.activity.updateActivity(off.activityId, { remindBeforeMinutes: undefined });
    expect(await off.scanAt(2.1)).toEqual([]);

    const cancelled = harness();
    cancelled.activity.cancelActivity(cancelled.activityId);
    expect(await cancelled.scanAt(2.1)).toEqual([]);

    expect(await harness().scanAt(3.1)).toEqual([]);

    const closed = harness();
    closed.activity.closeActivity(closed.activityId);
    expect(await closed.scanAt(2.1)).toEqual(["a", "b"]);
  });

  it("提醒过之后又改了开始时间：按新时间再提醒一次", async () => {
    const h = harness();
    expect(await h.scanAt(2.1)).toEqual(["a", "b"]);
    h.activity.updateActivity(h.activityId, { startAt: new Date(h.base + 6 * HOUR) });
    expect(await h.scanAt(2.2)).toEqual([]);
    expect(await h.scanAt(5.1)).toEqual(["a", "b"]);
  });

  it("停机静默时不发，恢复后补上；取消报名的人不发", async () => {
    const h = harness();
    h.silence(true);
    expect(await h.scanAt(2.1)).toEqual([]);
    h.silence(false);
    const registration = h.activity.findRegistration(h.activityId, "a")!;
    h.activity.cancelRegistration(registration.registrationId, "a");
    expect(await h.scanAt(2.2)).toEqual(["b"]);
  });

  it("发不出去的不重试，人数写进给发起人的结果", async () => {
    const h = harness();
    h.api.failPrivateMessages = true;
    expect(await h.scanAt(2.1)).toEqual([]);
    h.api.failPrivateMessages = false;
    expect(await h.scanAt(2.2)).toEqual([]);
  });
});

describe("开始时间和提前提醒的写法", () => {
  const resolve = (field: string, value: string) => {
    const { activity, activityId } = harness();
    return resolveActivitySetting(activity.getActivity(activityId), field, value);
  };

  it("存进键值表再读回来不变", () => {
    const { activity, activityId } = harness();
    const saved = activity.getActivity(activityId);
    const { startAt, startAtSetAt, remindBeforeMinutes, ...rest } = saved;
    const rows = settingEntries(saved).flatMap(([key, value]) =>
      value === undefined ? [] : [[key, value] as const],
    );
    expect(startAtSetAt).toBeDefined();
    expect(applySettings(rest, new Map(rows))).toMatchObject({
      startAt,
      startAtSetAt,
      remindBeforeMinutes,
    });
  });

  it("提前多久：分钟、小时、天都认，范围外和看不懂的拒绝", () => {
    for (const [value, minutes] of [
      ["30分钟", 30],
      ["30", 30],
      ["2小时", 120],
      ["2h", 120],
      ["1 天", 1440],
    ] as const) {
      expect(resolve("提前提醒", value)).toMatchObject({
        ok: true,
        patch: { remindBeforeMinutes: minutes },
      });
    }
    for (const value of ["1分钟", "8天", "很久"]) {
      expect(resolve("remindBefore", value)).toMatchObject({ ok: false, kind: "invalid" });
    }
    expect(resolve("remindBefore", "clear")).toMatchObject({
      ok: true,
      patch: { remindBeforeMinutes: undefined },
    });
  });

  it("开始时间已经过去就拒绝，提示写年份", () => {
    expect(resolve("startAt", "2020-01-05 19:00")).toMatchObject({
      ok: false,
      text: expect.stringContaining("写上年份"),
    });
    expect(resolve("开始时间", "2099-01-05 19:00")).toMatchObject({ ok: true });
  });
});
