import { EventEmitter } from "node:events";

import { afterEach, describe, expect, it, vi } from "vitest";

import { installCrashGuard } from "../src/app/boot/crashGuard.js";
import { createShutdown } from "../src/app/boot/shutdown.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("优雅停机", () => {
  it("某一步抛错，后面的落库和退出照走", async () => {
    const done: string[] = [];
    await createShutdown({
      steps: [
        {
          name: "gateway",
          run: () => {
            throw new Error("关不掉");
          },
        },
        { name: "admin-api", run: () => Promise.reject(new Error("关不掉")) },
        {
          name: "flush",
          run: async () => {
            done.push("flush");
          },
        },
      ],
      exit: () => done.push("exit"),
    })();
    expect(done).toEqual(["flush", "exit"]);
  });

  it("某一步卡住，到时间就往下走", async () => {
    vi.useFakeTimers();
    const done: string[] = [];
    const stopped = createShutdown({
      steps: [
        { name: "stuck", run: () => new Promise(() => {}), timeoutMs: 1_000 },
        { name: "flush", run: () => void done.push("flush") },
      ],
      exit: () => done.push("exit"),
    })();
    await vi.advanceTimersByTimeAsync(999);
    expect(done).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await stopped;
    expect(done).toEqual(["flush", "exit"]);
  });

  it("重复触发只停一次", async () => {
    const run = vi.fn();
    const exit = vi.fn();
    const shutdown = createShutdown({ steps: [{ name: "flush", run }], exit });
    await Promise.all([shutdown(), shutdown()]);
    await shutdown();
    expect(run).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });
});

describe("进程级兜底", () => {
  function install(flush: () => Promise<void>) {
    const events = new EventEmitter();
    const exit = vi.fn();
    installCrashGuard({ flush, exit, events: events as never, flushTimeoutMs: 1_000 });
    return { events, exit };
  }

  it("漏接的 Promise 错误不退出", () => {
    const { events, exit } = install(async () => {});
    events.emit("unhandledRejection", new Error("私信没发成"));
    expect(exit).not.toHaveBeenCalled();
  });

  it("没接住的异常先落库再以 1 退出，落库失败也退出", async () => {
    vi.useFakeTimers();
    const flush = vi.fn(async () => {});
    const ok = install(flush);
    ok.events.emit("uncaughtException", new Error("坏了"));
    ok.events.emit("uncaughtException", new Error("又坏了"));
    await vi.advanceTimersByTimeAsync(0);
    expect(flush).toHaveBeenCalledTimes(1);
    expect(ok.exit.mock.calls).toEqual([[1]]);

    const failed = install(() => Promise.reject(new Error("磁盘满")));
    failed.events.emit("uncaughtException", new Error("坏了"));
    await vi.advanceTimersByTimeAsync(0);
    expect(failed.exit.mock.calls).toEqual([[1]]);

    const stuck = install(() => new Promise(() => {}));
    stuck.events.emit("uncaughtException", new Error("坏了"));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(stuck.exit.mock.calls).toEqual([[1]]);
  });
});
