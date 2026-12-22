import { describe, expect, it } from "vitest";

import { RichMessageSender } from "../src/bot/richMessages.js";
import { WriteQueue } from "../src/infra/db/writeQueue.js";
import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import {
  ScheduledAnnouncementService,
  ScheduledAnnouncementStore,
  type AnnouncementContentInput,
} from "../src/modules/announcements/scheduledAnnouncements.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { EveryoneMentionService } from "../src/modules/notifications/everyoneMention.js";
import { GroupConfigStore } from "../src/modules/rules/groupConfig.js";
import { FakeGroupSettingsRepository } from "./helpers/fakeGroupConfigRepositories.js";

/** 官方按北京时间算自然日：15:59Z 是当天 23:59，16:00Z 已经是第二天。 */
const BEFORE_MIDNIGHT = new Date("2026-10-03T15:59:00Z");
const AFTER_MIDNIGHT = new Date("2026-10-03T16:00:00Z");
const TAG = "<qqbot-at-everyone />";

function setup(options: { enabled?: boolean; silenced?: () => boolean } = {}) {
  const api = new FakeQQOfficialAPI();
  const repository = new FakeGroupSettingsRepository();
  const queue = new WriteQueue();
  const clock = { now: BEFORE_MIDNIGHT };
  const sender = new RichMessageSender(api, {
    sendGuard: () => options.silenced?.() !== true,
  });
  const create = () =>
    new EveryoneMentionService({
      sender,
      enabled: () => options.enabled !== false,
      repository,
      queue,
      now: () => clock.now,
    });
  return { api, repository, queue, clock, sender, create, mention: create() };
}

/** 平台明确拒绝带标签的消息，其余照常。 */
function rejectTag(api: FakeQQOfficialAPI, error: Error): void {
  const send = api.sendGroupMessage.bind(api);
  api.sendGroupMessage = async (...args) => {
    if (args[1].includes(TAG)) {
      throw error;
    }
    return send(...args);
  };
}

const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" });

describe("EveryoneMentionService", () => {
  it("每群每天一次，按北京时间换日；各群分开算", async () => {
    const { api, clock, mention } = setup();

    expect(await mention.send("g1", "一")).toMatchObject({ status: "sent" });
    expect(await mention.send("g1", "二")).toMatchObject({ status: "skipped" });
    expect(await mention.send("g2", "三")).toMatchObject({ status: "sent" });
    clock.now = AFTER_MIDNIGHT;
    expect(await mention.send("g1", "四")).toMatchObject({ status: "sent" });

    expect(api.sentMessages.map((item) => item.content)).toEqual([
      `${TAG} 一`,
      `${TAG} 三`,
      `${TAG} 四`,
    ]);
  });

  it("重启后仍记得今天用过", async () => {
    const { queue, create, mention } = setup();
    await mention.send("g1", "一");
    await queue.flush();

    const restarted = create();
    await restarted.load();

    expect(await restarted.send("g1", "二")).toMatchObject({ status: "skipped" });
  });

  it("平台明确拒绝时退回这一次；没等到响应时不退", async () => {
    const rejected = setup();
    rejectTag(rejected.api, new Error("无权限"));
    expect(await rejected.mention.send("g1", "一")).toEqual({
      status: "failed",
      reason: "无权限",
    });
    expect(await rejected.mention.send("g1", "一")).toMatchObject({ status: "failed" });
    await rejected.queue.flush();
    expect(await rejected.repository.findAll()).toEqual([]);

    const lost = setup();
    rejectTag(lost.api, timeout);
    expect(await lost.mention.send("g1", "一")).toMatchObject({ status: "unknown" });
    expect(await lost.mention.send("g1", "一")).toMatchObject({ status: "skipped" });
  });

  it("停机静默时不发，也不占用次数；总开关关着时直接跳过", async () => {
    let silenced = true;
    const { api, mention } = setup({ silenced: () => silenced });
    expect(await mention.send("g1", "一")).toMatchObject({ status: "skipped" });
    silenced = false;
    expect(await mention.send("g1", "一")).toMatchObject({ status: "sent" });
    expect(api.sentMessages).toHaveLength(1);

    const off = setup({ enabled: false });
    expect(await off.mention.send("g1", "一")).toMatchObject({ status: "skipped" });
    expect(off.api.sentMessages).toHaveLength(0);
  });

  it("试验通道：Markdown 被拒、退回纯文本时不算 @ 到了", async () => {
    const { api, mention } = setup({ enabled: false });
    const send = api.sendGroupMessage.bind(api);
    api.sendGroupMessage = async (...args) => {
      if (args[3]?.markdown !== undefined) {
        throw new Error("markdown 不可用");
      }
      return send(...args);
    };

    expect(await mention.probe("g1", "试", "markdown")).toMatchObject({ status: "failed" });
  });
});

describe("定时发言 @全体", () => {
  function announce(
    content: AnnouncementContentInput,
    options: Parameters<typeof setup>[0] = {},
  ) {
    const base = setup(options);
    const audit = new AuditLogStore();
    const nine = new Date(2026, 9, 3, 9, 0, 0);
    const service = new ScheduledAnnouncementService({
      store: new ScheduledAnnouncementStore(),
      sender: base.sender,
      audit,
      everyoneMention: base.mention,
      now: () => nine,
    });
    const created = service.create({
      groupId: "g1",
      cron: "0 9 * * *",
      content: { text: "该交作业了", mentionAll: true, ...content },
      actorId: "admin",
    });
    if (!created.ok) {
      throw new Error(created.error);
    }
    const { id } = created.announcement;
    service.setEnabled(id, true, "admin");
    return {
      ...base,
      service,
      id,
      run: () => service.runOnce(nine),
      lastAudit: () => audit.all().at(-1)?.reason ?? "",
    };
  }

  it("纯文本：@ 和正文在同一条；卡片：先单发一条，卡片里没有标签", async () => {
    const text = announce({});
    expect(await text.run()).toMatchObject({ sent: 1 });
    expect(text.api.sentMessages.map((item) => item.content)).toEqual([`${TAG} 该交作业了`]);
    expect(text.lastAudit()).toContain("已 @全体");

    const card = announce({ mode: "card", title: "作业提醒" });
    expect(await card.run()).toMatchObject({ sent: 1 });
    expect(card.api.sentMessages).toHaveLength(2);
    expect(card.api.sentMessages[0]?.content).toBe(`${TAG} 作业提醒`);
    expect(card.api.sentMessages[1]?.markdown).toContain("该交作业了");
    expect(card.api.sentMessages[1]?.markdown).not.toContain(TAG);
  });

  it("平台拒绝 @：正文照发，私信说明原因", async () => {
    const h = announce({});
    rejectTag(h.api, new Error("无权限"));

    expect(await h.run()).toMatchObject({ sent: 1, failed: 0 });

    expect(h.api.sentMessages.map((item) => item.content)).toEqual(["该交作业了"]);
    expect(h.api.sentPrivateMessages[0]?.markdown).toContain("没能 @全体成员");
  });

  it("没等到响应：不重发，免得群里出现两条", async () => {
    const h = announce({});
    rejectTag(h.api, timeout);

    expect(await h.run()).toMatchObject({ sent: 0, failed: 1 });

    expect(h.api.sentMessages).toHaveLength(0);
    expect(h.api.sentPrivateMessages[0]?.markdown).toContain("可能已经发出");
  });

  it("总开关关着：只发正文，不私信打扰；手动试发不 @，不占用次数", async () => {
    const off = announce({}, { enabled: false });
    await off.run();
    expect(off.api.sentMessages.map((item) => item.content)).toEqual(["该交作业了"]);
    expect(off.api.sentPrivateMessages).toHaveLength(0);

    const manual = announce({});
    await manual.service.sendNow(manual.id, "admin");
    await manual.run();
    expect(manual.api.sentMessages.map((item) => item.content)).toEqual([
      "该交作业了",
      `${TAG} 该交作业了`,
    ]);
  });

  it("正文里不能手写 @全体 标签", () => {
    const { service, id } = announce({ mentionAll: false });

    expect(service.update(id, { content: { text: `${TAG} 大家好` } }, "admin")).toMatchObject({
      ok: false,
    });
  });
});

describe("恢复默认规则", () => {
  it("只清规则，不碰同一张表里的定时发言和当天 @全体 记录", async () => {
    const { repository, queue, mention } = setup();
    await mention.send("g1", "一");
    await repository.save({ groupId: "g1", key: "scheduledAnnouncements", value: "[]" });
    const config = new GroupConfigStore({ groupId: "__default__" }, undefined, queue, repository);
    config.setOverride({ groupId: "g1", floodEnabled: true });
    await queue.flush();
    expect(await repository.findAll()).toHaveLength(3);

    config.removeOverride("g1");
    await queue.flush();

    expect((await repository.findAll()).map((row) => row.key).sort()).toEqual([
      "everyoneMentionDay",
      "scheduledAnnouncements",
    ]);
  });
});
