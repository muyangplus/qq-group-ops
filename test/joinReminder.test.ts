import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { WriteQueue } from "../src/infra/db/writeQueue.js";
import { JoinRequestStatus } from "../src/kernel/enums.js";
import { setDisplayTimeZone } from "../src/kernel/timeFormat.js";
import type { JoinRequest } from "../src/modules/join/joinAudit.js";
import {
  JoinReminderService,
  type JoinReminderOptions,
} from "../src/modules/notifications/joinReminder.js";
import { GroupConfigStore } from "../src/modules/rules/groupConfig.js";
import { FakeGroupSettingsRepository } from "./helpers/fakeGroupConfigRepositories.js";

const at = (text: string): Date => new Date(`2026-12-${text}+08:00`);
const HOUR = 60 * 60 * 1_000;

beforeEach(() => {
  setDisplayTimeZone("Asia/Shanghai");
});
afterEach(() => {
  setDisplayTimeZone(undefined);
});

function harness(hours = 2) {
  const clock = { now: at("23T12:00") };
  const requests: JoinRequest[] = [];
  const state = {
    recipients: ["mod1"] as string[],
    syncs: 0,
    onSync: (): void => {},
  };
  const pushes: Array<{ groupId: string; dedupeId: string; markdown: string }> = [];
  const configStore = new GroupConfigStore({ groupId: "__default__" });
  configStore.setOverride({ groupId: "g1", joinRemindHours: hours });
  const repository = new FakeGroupSettingsRepository();
  const queue = new WriteQueue();
  const options: JoinReminderOptions = {
    joinAudit: {
      listPending: () => requests,
      pending: (groupId) => requests.filter((item) => item.groupId === groupId),
    },
    joinSync: {
      syncGroup: async () => {
        state.syncs += 1;
        state.onSync();
        return [];
      },
    },
    configStore,
    notifications: {
      subscribersFor: () => state.recipients,
      pushToSubscribers: async ({ groupId, dedupeId, recipients, cardFor }) => {
        pushes.push({
          groupId,
          dedupeId,
          markdown: JSON.stringify(cardFor(recipients![0]!)),
        });
        return { sent: 1 } as never;
      },
    },
    display: { group: () => "654321" },
    repository,
    queue,
    now: () => clock.now,
  };
  const submit = (requestId: string, createdAt: Date, groupId = "g1"): void => {
    requests.push({
      requestId,
      groupId,
      userId: "applicant-x",
      reason: "材化2211 张三",
      status: JoinRequestStatus.Pending,
      createdAt,
    } as JoinRequest);
  };
  return {
    clock, requests, state, pushes, configStore, queue, submit,
    open: () => new JoinReminderService(options),
  };
}

describe("入群申请超时提醒", () => {
  it("默认关", async () => {
    const { open, submit, pushes, state } = harness(0);
    submit("r1", at("20T12:00"));
    expect(await open().runOnce()).toBe(0);
    expect(pushes).toEqual([]);
    expect(state.syncs).toBe(0);
  });

  it("到时间才提醒，同一群合成一张，不带申请人的信息", async () => {
    const { open, submit, pushes } = harness();
    submit("r1", at("23T09:00"));
    submit("r2", at("23T10:00"));
    submit("r3", at("23T10:01"));
    submit("other", at("20T10:00"), "g2");
    expect(await open().runOnce()).toBe(1);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]!.markdown).toContain("2 条，最早的是");
    expect(pushes[0]!.markdown).toContain("共 3 条");
    expect(pushes[0]!.markdown).toContain("cb:pending:view:g1:1");
    expect(pushes[0]!.markdown).not.toMatch(/张三|applicant-x/u);
  });

  it("每条只提醒一次，重启后也不重复；新超时的一小时后再合成一张", async () => {
    const h = harness();
    h.submit("r1", at("23T09:00"));
    await h.open().runOnce();
    await h.queue.flush();

    const restarted = h.open();
    await restarted.load();
    h.submit("r2", at("23T10:10"));
    h.clock.now = at("23T12:30");
    expect(await restarted.runOnce()).toBe(0);
    h.clock.now = at("23T13:00");
    expect(await restarted.runOnce()).toBe(1);
    expect(h.pushes[1]!.markdown).toContain("1 条，最早的是");
    h.clock.now = new Date(h.clock.now.getTime() + 3 * HOUR);
    expect(await restarted.runOnce()).toBe(0);
  });

  it("夜里不发，早上 8 点补", async () => {
    const h = harness();
    h.submit("r1", at("23T20:00"));
    const service = h.open();
    for (const time of ["23T23:00", "24T03:00", "24T07:59"]) {
      h.clock.now = at(time);
      expect(await service.runOnce()).toBe(0);
    }
    h.clock.now = at("24T08:00");
    expect(await service.runOnce()).toBe(1);
  });

  it("发之前先对账：已经在 QQ 里处理掉的不提醒；对账失败照样提醒", async () => {
    const h = harness();
    h.submit("r1", at("23T09:00"));
    h.state.onSync = () => h.requests.splice(0);
    expect(await h.open().runOnce()).toBe(0);

    h.submit("r2", at("23T09:00"));
    h.state.onSync = () => {
      throw new Error("同步过于频繁");
    };
    expect(await h.open().runOnce()).toBe(1);
  });

  it("没人订阅时不算提醒过；群停用时不提醒", async () => {
    const h = harness();
    h.submit("r1", at("23T09:00"));
    const service = h.open();
    h.state.recipients = [];
    expect(await service.runOnce()).toBe(0);
    expect(h.state.syncs).toBe(0);

    h.state.recipients = ["mod1"];
    h.configStore.setOverride({ groupId: "g1", enabled: false });
    expect(await service.runOnce()).toBe(0);
    h.configStore.setOverride({ groupId: "g1", enabled: true });
    expect(await service.runOnce()).toBe(1);
  });
});
