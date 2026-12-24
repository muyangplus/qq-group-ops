import { describe, expect, it } from "vitest";

import { WriteFailureAlert } from "../src/app/boot/writeFailureAlert.js";
import type { RichMessage } from "../src/bot/richMessages.js";
import type { Queryable } from "../src/infra/db/queryable.js";
import { FileTransport } from "../src/kernel/logger.js";
import { TickScheduler } from "../src/kernel/tickScheduler.js";
import { SqlPollRepository } from "../src/modules/polls/pollRepository.js";
import { SqlRuleChangeRepository } from "../src/modules/rules/ruleChangeRepository.js";

const HOUR = 60 * 60 * 1_000;

describe("写库失败提醒", () => {
  it("有新失败才发，6 小时内不重复", async () => {
    const queue = { failures: 0, lastError: undefined as string | undefined };
    const cards: RichMessage[] = [];
    const alert = new WriteFailureAlert(queue, async (card) => {
      cards.push(card);
    });
    await alert.runOnce(0);
    expect(cards).toHaveLength(0);

    queue.failures = 2;
    queue.lastError = "database or disk is full";
    await alert.runOnce(0);
    expect(cards[0]!.markdown).toContain("2 条");
    expect(cards[0]!.markdown).toContain("disk is full");

    await alert.runOnce(7 * HOUR);
    expect(cards).toHaveLength(1);

    queue.failures = 5;
    await alert.runOnce(5 * HOUR);
    expect(cards).toHaveLength(1);
    await alert.runOnce(6 * HOUR);
    expect(cards).toHaveLength(2);
    expect(cards[1]!.markdown).toContain("3 条");
  });
});

describe("读不出来的行", () => {
  const dbWith = (rows: unknown[]): Queryable =>
    ({ query: async () => ({ rows }) }) as unknown as Queryable;
  const at = "2026-12-24T00:00:00.000Z";

  it("规则改动记录跳过坏行，保留好的", async () => {
    const row = { change_id: "c1", group_id: "g1", actor_id: "a", revert_of: "", created_at: at };
    const changes = await new SqlRuleChangeRepository(
      dbWith([
        { ...row, fields: "{坏的" },
        { ...row, change_id: "c2", fields: "[]" },
      ]),
    ).findAll();
    expect(changes).toHaveLength(1);
  });

  it("群投票跳过坏行，保留好的", async () => {
    const row = { poll_id: "p1", group_id: "g1", title: "聚餐", created_at: at, ends_at: at };
    const polls = await new SqlPollRepository(
      dbWith([
        { ...row, options: "{坏的" },
        { ...row, poll_id: "p2", options: "[]" },
      ]),
    ).findPolls();
    expect(polls).toHaveLength(1);
  });
});

describe("日志文件写不进去", () => {
  it("不抛错，关闭也能完成", async () => {
    const transport = new FileTransport("/dev/full");
    const entry = { timestamp: "", level: "info", scope: "t", message: "m" };
    transport.write(entry as never);
    await new Promise((done) => setTimeout(done, 50));
    transport.write(entry as never);
    await transport.close();
  });
});

describe("停机时的周期任务", () => {
  it("等正在跑的那个做完，不再开始后面的", async () => {
    const scheduler = new TickScheduler({ intervalMs: 1_000 });
    const runs: string[] = [];
    let release = (): void => {};
    scheduler.register({
      name: "slow",
      run: async () => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        runs.push("slow");
      },
    });
    scheduler.register({ name: "next", run: () => void runs.push("next") });
    void scheduler.runOnce();
    await Promise.resolve();
    scheduler.stop();
    const idle = scheduler.idle();
    release();
    await idle;
    expect(runs).toEqual(["slow"]);
  });
});
