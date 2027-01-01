import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CallbackRouter } from "../src/bot/callbackRouter.js";
import { RichMessageSender } from "../src/bot/richMessages.js";
import { CommandService } from "../src/app/commandService.js";
import { WriteQueue } from "../src/infra/db/writeQueue.js";
import { parsePollDraft, type Poll } from "../src/modules/polls/poll.js";
import { pollCard } from "../src/modules/polls/pollCards.js";
import { SqlPollRepository } from "../src/modules/polls/pollRepository.js";
import { PollService } from "../src/modules/polls/pollService.js";
import { SqlPrivacyRepository } from "../src/modules/privacy/privacyRepository.js";
import {
  api,
  auditLog,
  configStore,
  identityMap,
  joinApproval,
  joinAudit,
  joinSync,
  permissions,
} from "./helpers/commandHarness.js";
import { TEST_DATABASES } from "./helpers/testDatabases.js";

const NEW = "/vote new 周末去哪 | 爬山 | 看电影 | 烧烤";

let now: Date;
let sender: RichMessageSender;
let polls: PollService;
let service: CommandService;
let router: CallbackRouter;

function build(repository?: SqlPollRepository, queue?: WriteQueue): void {
  polls = new PollService({
    repository,
    queue,
    sender,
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
    polls,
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
  now = new Date("2026-12-22T04:00:00.000Z");
  sender = new RichMessageSender(api);
  build();
});

/** 发起一个投票并返回它。 */
async function start(text = NEW): Promise<Poll> {
  const result = await service.handle("g1", "admin", text);
  expect(result).toMatchObject({ ok: true, silent: true });
  return polls.list("g1")[0]!;
}

/** 点一次按钮，返回回应码。 */
async function click(
  buttonData: string,
  userId: string,
  groupId: string | undefined = "g1",
): Promise<number | undefined> {
  await router.handle({
    type: "interaction",
    interactionId: "i",
    interactionType: 11,
    groupId,
    userId,
    buttonData,
  });
  return api.interactionResponses.at(-1)?.[1];
}

const labels = (poll: Poll): string[][] =>
  pollCard(poll).keyboard!.content.rows.map((row) =>
    row.buttons.map((button) => button.label),
  );

const lastGroupCard = (): string => String(api.sentMessages.at(-1)?.markdown);

describe("群投票 · 发起", () => {
  it("把带选项按钮的卡片发送到群，群内不再多回一条", async () => {
    const poll = await start();

    expect(api.sentMessages).toHaveLength(1);
    expect(lastGroupCard()).toContain("**周末去哪**");
    expect(lastGroupCard()).toContain("12-23 12:00 截止");
    expect(labels(poll)).toEqual([["爬山", "看电影", "烧烤"], ["查看票数"]]);
    expect(auditLog.all().at(-1)).toMatchObject({
      action: "poll_create",
      actorId: "admin",
    });
  });

  it("选项太长时按钮改用序号，不超出行宽", async () => {
    const options = Array.from({ length: 8 }, (_, i) => `第${i + 1}个比较长的选项文字`);
    const poll = await start(`/vote new 题目 | ${options.join(" | ")}`);

    expect(labels(poll)).toEqual([
      ["选1", "选2", "选3", "选4", "选5"],
      ["选6", "选7", "选8"],
      ["查看票数"],
    ]);
    expect(lastGroupCard()).toContain("8. 第8个比较长的选项文字");
  });

  it("仅群管理员能发起", async () => {
    for (const userId of ["mod", "member"]) {
      const result = await service.handle("g1", userId, NEW);
      expect(result.ok).toBe(false);
      expect(result.text).toContain("权限不足");
    }
    expect(api.sentMessages).toHaveLength(0);
  });

  it("私信中只管一个群时直接发到那个群，并回执", async () => {
    const result = await service.handle(undefined, "admin", NEW);

    expect(result.silent).toBeUndefined();
    expect(result.text).toContain("投票已发送到群");
    expect(api.sentMessages[0]?.groupId).toBe("g1");
  });

  it("没有自定义按钮权限时说明原因、不发起，也不发没有按钮的卡", async () => {
    const send = api.sendGroupMessage.bind(api);
    api.sendGroupMessage = async (groupId, content, msgId, options) => {
      if (options?.keyboard) {
        throw new Error("不支持自定义按钮");
      }
      return send(groupId, content, msgId, options);
    };

    const result = await service.handle("g1", "admin", NEW);

    expect(result.ok).toBe(false);
    expect(result.text).toContain("自定义按钮");
    expect(result.text).toContain("开放平台");
    expect(api.sentMessages).toHaveLength(0);
    expect(polls.list("g1")).toEqual([]);

    // 权限开通后不用重启就能发起
    api.sendGroupMessage = send;
    await start();
    expect(sender.keyboardAvailable).toBe(true);
  });

  it("同时进行的投票有上限", async () => {
    for (let index = 0; index < 4; index += 1) {
      await start();
    }
    const result = await service.handle("g1", "admin", NEW);
    expect(result.text).toContain("请先结束一个");
  });
});

describe("群投票 · 点击按钮", () => {
  it("每人一票，可以改选；群内不为投票发消息", async () => {
    const { code } = await start();

    expect(await click(`cb:poll:vote:${code}:0`, "u1")).toBe(0);
    expect(await click(`cb:poll:vote:${code}:0`, "u1")).toBe(3);
    expect(await click(`cb:poll:vote:${code}:1`, "u1")).toBe(0);
    expect(await click(`cb:poll:vote:${code}:1`, "u2")).toBe(0);

    expect(polls.tally(polls.find(code)!)).toEqual({
      total: 2,
      counts: [0, 2, 0],
      leaders: [1],
    });
    expect(api.sentMessages).toHaveLength(1);
  });

  it("拒绝伪造的选项、其他群和私信中的投票", async () => {
    const { code } = await start();

    expect(await click(`cb:poll:vote:${code}:9`, "u1")).toBe(1);
    expect(await click(`cb:poll:vote:${code}:x`, "u1")).toBe(1);
    expect(await click(`cb:poll:vote:${code}:0`, "u1", "g2")).toBe(1);
    await router.handle({
      type: "interaction",
      interactionId: "p",
      interactionType: 11,
      userId: "u1",
      buttonData: `cb:poll:vote:${code}:0`,
    });
    expect(api.interactionResponses.at(-1)).toEqual(["p", 4]);
    expect(polls.tally(polls.find(code)!).total).toBe(0);
  });

  it("查看票数 30 秒内仅在群内发一次", async () => {
    const { code } = await start();
    await click(`cb:poll:vote:${code}:2`, "u1");

    expect(await click(`cb:poll:result:${code}`, "u1")).toBe(0);
    expect(lastGroupCard()).toContain("3. 烧烤：1 票（100%）");
    expect(await click(`cb:poll:result:${code}`, "u2")).toBe(2);
    expect(api.sentMessages).toHaveLength(2);

    now = new Date(now.getTime() + 30_000);
    expect(await click(`cb:poll:result:${code}`, "u2")).toBe(0);
  });

  it("只有管理员能用按钮结束，结束后不能再投", async () => {
    const { code } = await start();

    expect(await click(`cb:poll:end:${code}`, "mod")).toBe(5);
    expect(await click(`cb:poll:end:${code}`, "admin")).toBe(0);
    expect(lastGroupCard()).toContain("投票结果");
    expect(lastGroupCard()).toContain("无人投票");
    expect(await click(`cb:poll:vote:${code}:0`, "u1")).toBe(1);
  });
});

describe("群投票 · 截止与管理", () => {
  it("到期后立即停止收票，结果只公布一次", async () => {
    const { code } = await start(`${NEW} | 截止 2小时`);
    await click(`cb:poll:vote:${code}:0`, "u1");
    await click(`cb:poll:vote:${code}:1`, "u2");
    await polls.runOnce();
    expect(api.sentMessages).toHaveLength(1);

    now = new Date(now.getTime() + 2 * 60 * 60_000);
    expect(await click(`cb:poll:vote:${code}:0`, "u3")).toBe(1);
    await polls.runOnce();
    await polls.runOnce();

    expect(api.sentMessages).toHaveLength(2);
    expect(lastGroupCard()).toContain("并列最多：爬山、看电影");
  });

  it("私信中提前结束时，结果也发送到群", async () => {
    const { code } = await start();

    const result = await service.handle(undefined, "admin", `/vote end #${code}`);

    expect(result.text).toContain("投票结果");
    expect(lastGroupCard()).toContain("投票结果");
    const again = await service.handle(undefined, "admin", `/vote end #${code}`);
    expect(again.text).toContain("已结束");
  });

  it("列表列出进行中的投票和操作按钮", async () => {
    const { code } = await start();
    const list = await service.handle("g1", "admin", "/vote");

    expect(list.text).toContain(`#${code}`);
    expect(JSON.stringify(list.rich?.keyboard)).toContain(`cb:poll:end:${code}`);
  });
});

describe("parsePollDraft", () => {
  it.each([
    ["题目 | 甲", "2–8 个"],
    ["| 甲 | 乙", "题目"],
    ["题目 | 甲 | 甲", "重复"],
    ["题目 | 甲 | 乙 | 截止 明天", "格式为距当前的时长"],
    ["题目 | 甲 | 乙 | 截止 1分钟", "5 分钟到 30 天"],
    [`题目 | 甲 | ${"长".repeat(31)}`, "超出长度"],
  ])("%s → 报错", (text, message) => {
    const result = parsePollDraft(text);
    expect(result.ok ? "" : result.error).toContain(message);
  });

  it("支持全角竖线和截止时长", () => {
    expect(parsePollDraft("题目｜甲｜乙｜截止：3天")).toEqual({
      ok: true,
      draft: { title: "题目", options: ["甲", "乙"], durationMs: 3 * 86_400_000 },
    });
  });
});

for (const { name, create } of TEST_DATABASES) {
  describe(`群投票持久化 · ${name}`, () => {
    let database: Awaited<ReturnType<typeof create>>;
    beforeEach(async () => {
      database = await create();
    });
    afterEach(() => database.cleanup());

    it("重启后票数不丢、结果不重复公布，过期数据能清除", async () => {
      const queue = new WriteQueue();
      build(new SqlPollRepository(database.queryable), queue);
      const { code } = await start();
      await click(`cb:poll:vote:${code}:0`, "u1");
      await click(`cb:poll:vote:${code}:2`, "u1");
      await queue.flush();

      const queryable = await database.restart();
      build(new SqlPollRepository(queryable), queue);
      await polls.load();
      expect(polls.tally(polls.find(code)!).counts).toEqual([0, 0, 1]);
      expect(await click(`cb:poll:vote:${code}:2`, "u1")).toBe(3);

      now = new Date(now.getTime() + 25 * 60 * 60_000);
      await polls.runOnce();
      const sent = api.sentMessages.length;
      build(new SqlPollRepository(queryable), queue);
      await polls.load();
      await polls.runOnce();
      expect(api.sentMessages).toHaveLength(sent);

      expect(await polls.pruneOlderThan(now)).toBe(0);
      expect(await polls.pruneOlderThan(new Date(now.getTime() + 1))).toBe(1);
      const repository = new SqlPollRepository(queryable);
      expect(await repository.findPolls()).toEqual([]);
      expect(await repository.findVotes()).toEqual([]);
      expect(queue.failures).toBe(0);
    });

    it("匿名化后无法识别投票人，票数不变", async () => {
      const queue = new WriteQueue();
      const repository = new SqlPollRepository(database.queryable);
      build(repository, queue);
      const { code } = await start();
      await click(`cb:poll:vote:${code}:0`, "u1");
      await queue.flush();

      const privacy = new SqlPrivacyRepository(database.queryable);
      expect((await privacy.scan("u1")).pollVotes).toBe(1);
      await privacy.anonymize("u1", "anon-1");

      expect((await repository.findVotes()).map((vote) => vote.userId)).toEqual([
        "anon-1",
      ]);
    });
  });
}
