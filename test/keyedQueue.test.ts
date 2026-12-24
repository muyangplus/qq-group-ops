import { describe, expect, it } from "vitest";

import { KeyedQueue } from "../src/kernel/keyedQueue.js";

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("KeyedQueue", () => {
  it("同时执行的不超过上限，做完一个补一个", async () => {
    const queue = new KeyedQueue(2);
    const finish: Array<() => void> = [];
    const jobs = ["a", "b", "c"].map((key) =>
      queue.run(key, () => new Promise<void>((resolve) => finish.push(resolve))),
    );
    await tick();
    expect(finish).toHaveLength(2);
    expect(queue.size).toBe(3);
    finish[0]!();
    await tick();
    expect(finish).toHaveLength(3);
    finish.forEach((done) => done());
    await Promise.all(jobs);
    await queue.idle();
    expect(queue.size).toBe(0);
  });

  it("失败交给提交的人，同一个键后面的照常执行", async () => {
    const queue = new KeyedQueue(1);
    const failed = queue.run("a", async () => {
      throw new Error("boom");
    });
    const next = queue.run("a", async () => "ok");
    await expect(failed).rejects.toThrow("boom");
    await expect(next).resolves.toBe("ok");
  });
});
