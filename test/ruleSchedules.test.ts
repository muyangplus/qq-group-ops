import { describe, expect, it } from "vitest";

import { JoinDecisionMode } from "../src/kernel/enums.js";
import {
  DEFAULT_GROUP_ID,
  GroupConfigStore,
  type GroupConfigOverride,
} from "../src/modules/rules/groupConfig.js";
import { parseRuleSetting } from "../src/modules/rules/ruleParsing.js";
import {
  describeScheduleTime,
  type RuleSchedule,
  scheduleAt,
  schedulesOverlap,
} from "../src/modules/rules/ruleSchedules.js";
import { WriteQueue } from "../src/infra/db/writeQueue.js";
import {
  FakeGroupConfigRepository,
  FakeGroupSettingsRepository,
} from "./helpers/fakeGroupConfigRepositories.js";

const night: RuleSchedule = {
  start: "23:00",
  end: "07:00",
  days: [],
  set: { floodMaxMessages: 5 },
};
/** 北京时间；2026-12-23 是周三。 */
const at = (day: number, time: string): Date =>
  new Date(`2026-12-${day}T${time}:00+08:00`);

const json = (value: unknown): string => JSON.stringify(value);
const parse = (store: GroupConfigStore, value: unknown): GroupConfigOverride =>
  parseRuleSetting("g1", "schedules", json(value), store);

describe("时段的时间判断", () => {
  it("跨零点：含开始、不含结束，两头都算同一段", () => {
    expect(scheduleAt([night], at(23, "22:59"))).toBeUndefined();
    expect(scheduleAt([night], at(23, "23:00"))).toBe(night);
    expect(scheduleAt([night], at(24, "06:59"))).toBe(night);
    expect(scheduleAt([night], at(24, "07:00"))).toBeUndefined();
  });

  it("星期按开始那天算：周六夜里的时段一直用到周日早上", () => {
    const saturday = { ...night, days: [6] };
    expect(scheduleAt([saturday], at(26, "23:30"))).toBe(saturday);
    expect(scheduleAt([saturday], at(27, "06:00"))).toBe(saturday);
    expect(scheduleAt([saturday], at(26, "06:00"))).toBeUndefined();
    expect(scheduleAt([saturday], at(27, "23:30"))).toBeUndefined();
  });

  it("开始和结束相同是 24 小时", () => {
    const weekend = { ...night, start: "00:00", end: "00:00", days: [0, 6] };
    expect(scheduleAt([weekend], at(27, "23:59"))).toBe(weekend);
    expect(scheduleAt([weekend], at(28, "00:00"))).toBeUndefined();
    expect(describeScheduleTime(weekend)).toBe("周日、周六全天");
    expect(describeScheduleTime(night)).toBe("每天 23:00 到次日 07:00");
  });

  it("重叠：首尾相接不算，隔天撞上也算", () => {
    const day = { ...night, start: "07:00", end: "23:00" };
    expect(schedulesOverlap(night, day)).toBe(false);
    expect(
      schedulesOverlap(
        { ...night, days: [6] },
        { ...night, start: "06:00", end: "08:00", days: [0] },
      ),
    ).toBe(true);
  });
});

describe("时段规则的取值", () => {
  it("时段里换掉写明的字段，时段外用回平时的，保存的规则不变", () => {
    const store = new GroupConfigStore();
    store.setOverride({ groupId: "g1", floodMaxMessages: 20, schedules: [night] });
    expect(store.getAt("g1", at(23, "23:30")).floodMaxMessages).toBe(5);
    expect(store.getAt("g1", at(23, "12:00")).floodMaxMessages).toBe(20);
    expect(store.get("g1").floodMaxMessages).toBe(20);
  });

  it("继承全局的时段时，群里单独设置过的项不变", () => {
    const store = new GroupConfigStore();
    store.setOverride({
      groupId: DEFAULT_GROUP_ID,
      schedules: [{ ...night, set: { floodMaxMessages: 5, blockLinks: true } }],
    });
    store.setOverride({ groupId: "g1", floodMaxMessages: 20 });
    const config = store.getAt("g1", at(23, "23:30"));
    expect(config.floodMaxMessages).toBe(20);
    expect(config.blockLinks).toBe(true);
    expect(store.activeSchedule("g1", at(23, "23:30"))?.rules).toEqual({
      blockLinks: true,
    });
    // 显式设成「没有时段」就不跟全局
    store.setOverride({ groupId: "g1", schedules: [] });
    expect(store.getAt("g1", at(23, "23:30")).blockLinks).toBe(false);
  });

  it("时段里写了「全部人工」，旧的自动通过开关不能盖过它", () => {
    const store = new GroupConfigStore();
    store.setOverride({
      groupId: "g1",
      autoApproveJoin: true,
      schedules: [{ ...night, set: { joinDecision: JoinDecisionMode.Manual } }],
    });
    expect(store.getAt("g1", at(23, "23:30")).autoApproveJoin).toBe(false);
    expect(store.getAt("g1", at(23, "12:00")).autoApproveJoin).toBe(true);
  });

  it("每一项和单独设置时走同一套校验，存进库再读回来一样", async () => {
    const repository = new FakeGroupConfigRepository();
    const settings = new FakeGroupSettingsRepository();
    const store = new GroupConfigStore(undefined, repository, new WriteQueue(), settings);
    store.setOverride(
      parse(store, [
        {
          start: "23:00",
          end: "07:00",
          days: [6, 0, 6],
          set: {
            muteDurationSeconds: "3600",
            wordFilterEnabled: "on",
            floodActions: "recall,mute",
            joinDecision: "manual",
          },
        },
      ]),
    );
    await store.flush();
    const reloaded = new GroupConfigStore(undefined, repository, undefined, settings);
    await reloaded.load();
    expect(reloaded.get("g1").schedules).toEqual(store.get("g1").schedules);
    expect(reloaded.get("g1").schedules[0]).toMatchObject({
      days: [0, 6],
      set: { muteDurationSeconds: 3600, wordFilterEnabled: true, joinDecision: "manual" },
    });
  });

  it.each([
    ["重叠", [{ ...night, set: { blockLinks: "on" } }, { ...night, set: { blockLinks: "on" } }], /有重叠/u],
    ["时间写错", [{ ...night, start: "25:00" }], /23:00 这样/u],
    ["没选规则", [{ ...night, set: {} }], /还没有选/u],
    ["不能换的字段", [{ ...night, set: { keywords: "a" } }], /不能按时段换/u],
    ["值不合法", [{ ...night, set: { floodMaxMessages: "1" } }], /刷屏条数/u],
  ])("%s：整份拒绝", (_name, value, message) => {
    expect(() => parse(new GroupConfigStore(), value)).toThrow(message);
  });
});
