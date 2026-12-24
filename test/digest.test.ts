import { afterEach, describe, expect, it } from "vitest";

import { createRuntime } from "../src/app/runtime.js";
import { createAdminApiEntities } from "../src/adminApi/entityRef.js";
import type { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { loadSettings } from "../src/kernel/config.js";
import { displayDayStart, setDisplayTimeZone } from "../src/kernel/timeFormat.js";
import { DigestService } from "../src/modules/digest/digest.js";
import { dueDigests } from "../src/modules/digest/digestSchedule.js";
import type { NotifyChannel } from "../src/modules/notifications/notifications.js";

const ALL = "__all__";
/** 2026-12-22 是周二，21 日是周一。 */
const at = (text: string): Date => new Date(`${text}+08:00`);
const TUESDAY_9 = at("2026-12-22T09:00:30");
const MONDAY_9 = at("2026-12-21T09:00:30");

afterEach(() => setDisplayTimeZone(undefined));

async function harness(now: Date) {
  const runtime = createRuntime(
    loadSettings({ DATABASE_URL: "memory", ADMIN_USER_IDS: "root" }),
  );
  await runtime.load();
  runtime.seedSuperAdminNotifications();
  runtime.permissions.grantGroupAdmin("g1", "admin1");
  const clock = { now };
  const build = (): DigestService =>
    new DigestService({
      notifications: runtime.notifications,
      joinAudit: runtime.joinAudit,
      appeals: runtime.appeals,
      punishments: runtime.punishments,
      activity: runtime.activity,
      display: runtime.display,
      hour: () => runtime.platform.get("digestHour"),
      now: () => clock.now,
    });
  const punish = async (groupId: string, createdAt: Date): Promise<void> => {
    const record = await runtime.punishments.create({
      groupId,
      userId: "member",
      actions: {
        recalled: true,
        muted: false,
        muteDurationSeconds: 0,
        kicked: false,
        blacklist: "",
      },
    });
    // 服务给的是内存里的记录：直接改成要测的时间
    runtime.punishments.get(record.recordId)!.createdAt = createdAt;
  };
  const apply = (groupId: string, requestId: string): void => {
    runtime.joinAudit.submit(groupId, "newcomer", "", requestId);
  };
  const subscribe = (userId: string, scope: string, topic: NotifyChannel): void =>
    runtime.notifications.subscribe(userId, scope, topic);
  return {
    runtime,
    clock,
    build,
    digest: build(),
    punish,
    apply,
    subscribe,
    sent: (runtime.api as FakeQQOfficialAPI).sentPrivateMessages,
  };
}

describe("小结发送时间", () => {
  it("只在设定钟点后 3 小时内发；周一多一份每周小结", () => {
    const ids = (text: string): string[] =>
      dueDigests(at(text), 9).map((due) => due.dedupeId);
    expect(ids("2026-12-22T08:59:59")).toEqual([]);
    expect(ids("2026-12-22T09:00:00")).toEqual(["digest:daily:2026-12-21"]);
    expect(ids("2026-12-22T11:59:59")).toEqual(["digest:daily:2026-12-21"]);
    expect(ids("2026-12-22T12:00:00")).toEqual([]);
    expect(ids("2026-12-21T09:00:00")).toEqual([
      "digest:daily:2026-12-20",
      "digest:weekly:2026-12-20",
    ]);
  });

  it("每周统计上周一到上周日", () => {
    const weekly = dueDigests(MONDAY_9, 9)[1]!;
    expect(weekly.range.from).toEqual(at("2026-12-14T00:00:00"));
    expect(weekly.range.to).toEqual(at("2026-12-21T00:00:00"));
  });

  it("按展示时区算零点，夏令时切换日也对", () => {
    setDisplayTimeZone("America/New_York");
    // 2026-03-08 凌晨 2 点拨快：当天零点还是 -05:00，次日零点是 -04:00
    const noon = new Date("2026-03-08T16:00:00Z");
    expect(displayDayStart(noon)).toEqual(new Date("2026-03-08T05:00:00Z"));
    expect(displayDayStart(noon, 1)).toEqual(new Date("2026-03-09T04:00:00Z"));
  });
});

describe("DigestService", () => {
  it("默认没人订阅，全局超管也不会被自动订上", async () => {
    const { digest, apply, sent, runtime } = await harness(TUESDAY_9);
    apply("g1", "r1");
    expect(await digest.runOnce()).toBe(0);
    runtime.notifications.setTopicLevel("daily_digest", 240);
    runtime.seedSuperAdminNotifications();
    expect(runtime.notifications.isSubscribed("root", ALL, "daily_digest")).toBe(false);
    expect(sent).toEqual([]);
  });

  it("一条都没有就不发", async () => {
    const { digest, subscribe, punish, sent } = await harness(TUESDAY_9);
    subscribe("root", ALL, "daily_digest");
    // 前天的和今天的都不算昨天
    await punish("g1", at("2026-12-20T23:59:59"));
    await punish("g1", at("2026-12-22T00:00:00"));
    expect(await digest.runOnce()).toBe(0);
    expect(sent).toEqual([]);
  });

  it("订「全部」合成一张，逐群列明细；带退订按钮", async () => {
    const { digest, subscribe, apply, punish, sent } = await harness(TUESDAY_9);
    subscribe("root", ALL, "daily_digest");
    apply("g1", "r1");
    apply("g1", "r2");
    await punish("g2", at("2026-12-21T12:00:00"));
    expect(await digest.runOnce()).toBe(1);
    expect(sent).toHaveLength(1);
    const text = sent[0]!.markdown ?? "";
    expect(text).toContain("每日小结 · 12月21日");
    expect(text).toContain("入群申请 2 条，申诉 0 条");
    expect(text).toContain("处罚 1 次，活动报名 0 人次");
    expect(text).toMatch(/待审批 2\n- .*：处罚 1/u);
    const keyboard = JSON.stringify(sent[0]);
    expect(keyboard).toContain("cb:notify:unsub:daily_digest:__all__");
    expect(keyboard).toContain("cb:pending:view:g1:1");
  });

  it("只统计自己够得着的群；只订一个群的退订只退那个群", async () => {
    const { digest, subscribe, apply, sent } = await harness(TUESDAY_9);
    subscribe("admin1", ALL, "daily_digest");
    apply("g2", "r2");
    expect(await digest.runOnce()).toBe(0);

    const second = await harness(TUESDAY_9);
    second.subscribe("admin1", "g1", "daily_digest");
    second.apply("g1", "r1");
    second.apply("g2", "r2");
    expect(await second.digest.runOnce()).toBe(1);
    expect(second.sent[0]!.markdown).toContain("入群申请 1 条");
    expect(JSON.stringify(second.sent[0])).toContain("cb:notify:unsub:daily_digest:g1");
    expect(sent).toEqual([]);
  });

  it("同一天只发一次：窗口内新来的事和重启都不会再发；第二天照常", async () => {
    const { digest, build, clock, subscribe, apply, sent } = await harness(TUESDAY_9);
    subscribe("root", ALL, "daily_digest");
    apply("g1", "r1");
    await digest.runOnce();
    clock.now = at("2026-12-22T10:00:00");
    apply("g1", "r2");
    await digest.runOnce();
    // 换一个新实例 = 重启
    await build().runOnce();
    expect(sent).toHaveLength(1);
    clock.now = at("2026-12-23T09:00:00");
    await digest.runOnce();
    expect(sent).toHaveLength(2);
  });

  it("每周小结：周一发，标题写起止日期", async () => {
    const { digest, subscribe, punish, sent } = await harness(MONDAY_9);
    subscribe("root", ALL, "weekly_digest");
    await punish("g1", at("2026-12-14T00:00:00"));
    await punish("g1", at("2026-12-13T23:59:59"));
    expect(await digest.runOnce()).toBe(1);
    expect(sent[0]!.markdown).toContain("每周小结 · 12月14日至12月20日");
    expect(sent[0]!.markdown).toContain("处罚 1 次");
  });

  it("后台投递记录里显示「全部群」", () => {
    expect(createAdminApiEntities().group(ALL).label).toBe("全部群");
  });
});
