import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRestartFlow } from "../src/app/boot/restartFlow.js";
import type { Runtime } from "../src/app/runtimeTypes.js";
import type { DeployWatcher } from "../src/modules/ops/deployWatcher.js";
import { spawnRespawnHelper } from "../src/modules/ops/respawn.js";
import { writeRestartNotice } from "../src/modules/ops/restartNotice.js";

vi.mock("../src/modules/ops/respawn.js", () => ({
  spawnRespawnHelper: vi.fn(),
}));
vi.mock("../src/modules/ops/restartNotice.js", async (original) => ({
  ...(await original<object>()),
  writeRestartNotice: vi.fn(),
}));

const spawn = vi.mocked(spawnRespawnHelper);

/** `force` 跳过自检子进程；自检本身由 `restartPreflight.test.ts` 覆盖。 */
const manual = { requestedBy: "admin", force: true, targetVersion: "9.9.9" };

function setup() {
  const sendPrivateCard = vi.fn(async () => ({ ok: true, detail: "" }));
  const markStopped = vi.fn();
  const runtime = {
    flush: async () => {},
    notifications: { sendPrivateCard },
    permissions: { listSuperAdmins: () => ["root-a", "root-b"] },
    stop: { markStopped },
  } as unknown as Runtime;
  const watcher = { markScheduled: vi.fn(), blockVersion: vi.fn() };
  const shutdown = vi.fn(async () => {});
  const flow = createRestartFlow({
    runtime,
    deployWatcher: watcher as unknown as DeployWatcher,
    shutdown,
  });
  return { flow, watcher, shutdown, sendPrivateCard, markStopped };
}

describe("重启 / 停机流程", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("两条入口撞车时只重启一次，并回写部署监测", async () => {
    spawn.mockReturnValue({ ok: true, detail: "", failed: () => false });
    const { flow, watcher, shutdown } = setup();

    flow.restart(manual);
    flow.restart({ ...manual, requestedBy: "deploy-watcher", reason: "deploy" });
    await vi.advanceTimersByTimeAsync(5_000);

    expect(spawn).toHaveBeenCalledTimes(1);
    expect(writeRestartNotice).toHaveBeenCalledTimes(1);
    expect(watcher.markScheduled).toHaveBeenCalledWith("9.9.9");
    expect(shutdown).toHaveBeenCalledTimes(1);
  });

  it("助手起不来：不退出、通知发起人、之后还能再试", async () => {
    spawn.mockReturnValue({ ok: false, detail: "boom", failed: () => true });
    const { flow, watcher, shutdown, sendPrivateCard } = setup();

    flow.restart(manual);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(shutdown).not.toHaveBeenCalled();
    expect(watcher.blockVersion).toHaveBeenCalled();
    expect(sendPrivateCard.mock.calls.map((call) => (call as unknown[])[0])).toEqual([
      "admin",
    ]);

    flow.restart(manual);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(spawn).toHaveBeenCalledTimes(2);
  });

  it("自动重启失败时通知全部超管", async () => {
    // 助手起来后、旧进程退出前又报错：撤销退出
    spawn.mockReturnValue({ ok: true, detail: "late", failed: () => true });
    const { flow, shutdown, sendPrivateCard } = setup();

    flow.restart({ ...manual, requestedBy: "deploy-watcher", reason: "deploy" });
    await vi.advanceTimersByTimeAsync(5_000);

    expect(shutdown).not.toHaveBeenCalled();
    expect(sendPrivateCard.mock.calls.map((call) => (call as unknown[])[0])).toEqual([
      "root-a",
      "root-b",
    ]);
  });

  it("/stop 写留痕、延迟退出，且不拉起重启助手", async () => {
    const { flow, shutdown, markStopped } = setup();

    expect(flow.stop({ requestedBy: "admin" })).toBe(true);
    expect(markStopped).toHaveBeenCalledWith({ by: "admin", reason: "manual" });
    expect(shutdown).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(shutdown).toHaveBeenCalledTimes(1);
    expect(spawn).not.toHaveBeenCalled();
  });
});
