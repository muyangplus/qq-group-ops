import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { handleOfficialEvent } from "../src/app/boot/officialEvents.js";
import { createRuntime } from "../src/app/runtime.js";
import type { Runtime } from "../src/app/runtimeTypes.js";
import { WriteQueue } from "../src/infra/db/writeQueue.js";
import type { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { QQOfficialEventMapper } from "../src/infra/qq/qqOfficialEventMapper.js";
import { loadSettings } from "../src/kernel/config.js";
import { buildJoinRequestCard } from "../src/modules/join/joinRequestCard.js";
import { SqlMemberChangeRepository } from "../src/modules/join/memberChangeRepository.js";
import { MemberChangeService } from "../src/modules/join/memberChanges.js";
import { SqlPrivacyRepository } from "../src/modules/privacy/privacyRepository.js";
import { TEST_DATABASES } from "./helpers/testDatabases.js";

const T0 = new Date("2026-12-22T04:00:00.000Z");
const at = (minutes: number): Date => new Date(T0.getTime() + minutes * 60_000);

describe("MemberChangeService", () => {
  let now: Date;
  let changes: MemberChangeService;

  beforeEach(() => {
    now = T0;
    changes = new MemberChangeService({ now: () => now });
  });

  it("记最近一次进群和离开，按群分开", () => {
    changes.recordJoin("g1", "u1", at(0));
    changes.recordLeave("g1", "u1", at(60));
    changes.recordJoin("g1", "u1", at(120));

    expect(changes.lastJoinedAt("g1", "u1")).toEqual(at(120));
    expect(changes.lastDeparture("g1", "u1")).toEqual({ at: at(60), byBot: false });
    expect(changes.lastJoinedAt("g2", "u1")).toBeUndefined();
    expect(changes.lastDeparture("g2", "u1")).toBeUndefined();
  });

  it("重投的事件只算一次；很快退了又进要照算", () => {
    changes.recordJoin("g1", "u1", at(0));
    changes.recordJoin("g1", "u1", at(1));
    expect(changes.listAll()).toHaveLength(1);

    changes.recordLeave("g1", "u1", at(2));
    changes.recordJoin("g1", "u1", at(3));
    expect(changes.listAll().map(({ kind }) => kind)).toEqual(["join", "leave", "join"]);
  });

  it("机器人移出的单独标出来，事件比接口返回早到也认得", async () => {
    await changes.trackRemoval("g1", "u1", async () => {
      changes.recordLeave("g1", "u1", at(0));
    });
    expect(changes.lastDeparture("g1", "u1")?.byBot).toBe(true);

    await changes.trackRemoval("g1", "u2", async () => undefined);
    changes.recordLeave("g2", "u2", at(1));
    changes.recordLeave("g1", "u2", at(1));
    expect(changes.lastDeparture("g1", "u2")?.byBot).toBe(true);
    expect(changes.lastDeparture("g2", "u2")?.byBot).toBe(false);
  });

  it("移出失败，或过了很久才离开，都不算机器人移出", async () => {
    await expect(
      changes.trackRemoval("g1", "u1", () => Promise.reject(new Error("没权限"))),
    ).rejects.toThrow("没权限");
    changes.recordLeave("g1", "u1", at(1));
    expect(changes.lastDeparture("g1", "u1")?.byBot).toBe(false);

    await changes.trackRemoval("g1", "u2", async () => undefined);
    now = at(30);
    changes.recordLeave("g1", "u2", at(30));
    expect(changes.lastDeparture("g1", "u2")?.byBot).toBe(false);
  });
});

describe.each(TEST_DATABASES)("进出记录落库（$name）", ({ create }) => {
  let database: Awaited<ReturnType<typeof create>>;

  beforeEach(async () => {
    database = await create();
  });
  afterEach(() => database.cleanup());

  it("重启后还在，过期的会清除，匿名化后无法识别人", async () => {
    const queue = new WriteQueue();
    const open = () =>
      new MemberChangeService({
        repository: new SqlMemberChangeRepository(database.queryable),
        queue,
      });
    const first = open();
    first.recordJoin("g1", "u1", at(0));
    first.recordLeave("g1", "u1", at(60));
    await queue.flush();

    const second = open();
    await second.load();
    expect(second.lastJoinedAt("g1", "u1")).toEqual(at(0));
    expect(second.lastDeparture("g1", "u1")).toEqual({ at: at(60), byBot: false });

    expect(await second.pruneOlderThan(at(30))).toBe(1);
    await new SqlPrivacyRepository(database.queryable).anonymize("u1", "anon:x");
    const third = open();
    await third.load();
    expect(third.listAll()).toEqual([
      { groupId: "g1", userId: "anon:x", kind: "leave", at: at(60) },
    ]);
  });
});

describe("进出事件与再次申请的提示", () => {
  let runtime: Runtime;
  const emit = (eventType: string, payload: Record<string, unknown>) =>
    handleOfficialEvent(runtime, { eventType, payload });

  beforeEach(async () => {
    runtime = createRuntime(
      loadSettings({ DATABASE_URL: "memory", ADMIN_USER_IDS: "root" }),
    );
    await runtime.load();
    runtime.seedSuperAdminNotifications();
  });

  it("被邀请进群的人也算新人，按「仅检查新成员」拦截广告", async () => {
    runtime.configStore.setOverride({
      groupId: "g1",
      blockLinks: true,
      adNewcomerDays: 7,
    });
    const send = (userId: string) =>
      runtime.router.handle({
        type: "group_message",
        groupId: "g1",
        userId,
        messageId: `m-${userId}`,
        content: "https://ad.example.com",
      });
    runtime.memberChanges.recordJoin("g1", "invited", new Date());
    expect((await send("invited")).action).toBe("recall");
    expect((await send("veteran")).action).toBe("allow");
  });

  it("离群只记录，不发私信；同类事件每次都回调", async () => {
    await emit("GROUP_MEMBER_REMOVE", {
      group_openid: "g1",
      member_openid: "u1",
      timestamp: T0.getTime() / 1_000,
    });
    expect(runtime.memberChanges.lastDeparture("g1", "u1")).toEqual({
      at: T0,
      byBot: false,
    });
    expect((runtime.api as FakeQQOfficialAPI).sentPrivateMessages).toEqual([]);

    const seen: string[] = [];
    const mapper = new QQOfficialEventMapper({
      onUnhandledEvent: (info) => seen.push(info.eventType),
    });
    mapper.map("GROUP_MEMBER_REMOVE", {});
    mapper.map("GROUP_MEMBER_REMOVE", {});
    expect(seen).toHaveLength(2);
  });

  it("缺成员 ID 的离群事件交给通用提醒", async () => {
    await emit("GROUP_MEMBER_REMOVE", { group_openid: "g1" });
    expect(runtime.memberChanges.listAll()).toEqual([]);
    expect((runtime.api as FakeQQOfficialAPI).sentPrivateMessages).toHaveLength(1);
  });

  it("真实装配：机器人移出后离群，再次申请时推送卡和 /pending 都有提示", async () => {
    await runtime.commandService.handle("g1", "root", "/bind qq 10001");
    await runtime.commandService.handle("g1", "root", "/bind group 50001");
    await runtime.api.removeGroupMember("g1", "u1");
    await emit("GROUP_MEMBER_REMOVE", { group_openid: "g1", member_openid: "u1" });
    await emit("GROUP_MEMBER_REMOVE", { group_openid: "g1", member_openid: "u2" });

    runtime.joinAudit.submit("g1", "u1", "再来一次", "r1");
    runtime.joinAudit.submit("g1", "u2", "再来一次", "r2");
    runtime.joinAudit.submit("g1", "u3", "第一次来", "r3");
    const result = await runtime.commandService.handle("g1", "root", "/pending");
    const text = result.rich?.markdown ?? result.text;
    expect(text.match(/曾被机器人移出本群/gu)).toHaveLength(1);
    expect(text.match(/QQ 未提供是主动退群还是被移出/gu)).toHaveLength(1);

    runtime.notifications.subscribe("root", "g1", "join");
    await runtime.notifications.notifyJoinRequest({
      groupId: "g1",
      requestId: "r1",
      userId: "u1",
      reason: "再来一次",
    });
    const cards = (runtime.api as FakeQQOfficialAPI).sentPrivateMessages;
    expect(cards.at(-1)?.markdown).toContain("曾被机器人移出本群");
  });

  it("没有离开过的申请不加这一行", () => {
    const card = buildJoinRequestCard({
      groupId: "g1",
      requestId: "r1",
      userId: "u1",
      reason: "",
      recipientId: "root",
    });
    expect(card.markdown).not.toContain("本群");
  });
});
