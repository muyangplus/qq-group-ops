import { describe, expect, it } from "vitest";

import {
  drainBackgroundTasks,
  runInBackground,
} from "../src/kernel/backgroundTasks.js";

/** 后台收尾任务：调用方不等，停机前要等，失败不外溢。 */
describe("后台收尾任务", () => {
  it("调用方立即继续；停机等待会等到任务做完", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let done = false;
    runInBackground("slow", async () => {
      await gate;
      done = true;
    });
    expect(done).toBe(false);

    const drained = drainBackgroundTasks();
    release();
    await drained;
    expect(done).toBe(true);
  });

  it("任务失败（含同步抛错）不会变成未处理拒绝，也不影响其他任务", async () => {
    let done = false;
    runInBackground("rejects", async () => {
      throw new Error("boom");
    });
    runInBackground("throws", () => {
      throw new Error("sync boom");
    });
    runInBackground("ok", async () => {
      done = true;
    });
    await expect(drainBackgroundTasks()).resolves.toBeUndefined();
    expect(done).toBe(true);
  });

  it("任务一直不结束时，到时限就放弃等待", async () => {
    let release!: () => void;
    runInBackground("stuck", () => new Promise<void>((resolve) => {
      release = resolve;
    }));
    await expect(drainBackgroundTasks(20)).resolves.toBeUndefined();
    release();
    await drainBackgroundTasks();
  });
});
