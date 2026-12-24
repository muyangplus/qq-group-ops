import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";

const log = getLogger("shutdown");

/**
 * 单步默认最多等多久。
 *
 * 所有步骤的上限加起来要小于 60 秒：重启助手（`scripts/respawn.mjs`）只等旧进程这么久。
 */
const STEP_TIMEOUT_MS = 4_000;

export interface ShutdownStep {
  name: string;
  run: () => Promise<void> | void;
  timeoutMs?: number;
}

export interface ShutdownOptions {
  steps: readonly ShutdownStep[];
  /** 全部走完之后（退出进程）。 */
  exit: () => void;
}

/**
 * 优雅停机：按顺序走完每一步再退出。
 *
 * 某一步出错或超时只记日志，后面的照走，否则网关关不掉就会连数据都不落库。
 * 重复调用（`/restart` 途中又收到 SIGTERM）返回同一次停机。
 */
export function createShutdown(options: ShutdownOptions): () => Promise<void> {
  let running: Promise<void> | undefined;
  const run = async (): Promise<void> => {
    for (const step of options.steps) {
      try {
        await withTimeout(step, step.timeoutMs ?? STEP_TIMEOUT_MS);
      } catch (error) {
        log.error("shutdown step failed", {
          step: step.name,
          error: formatError(error),
        });
      }
    }
    options.exit();
  };
  return () => (running ??= run());
}

async function withTimeout(step: ShutdownStep, timeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`超过 ${timeoutMs} 毫秒没有完成`)),
      timeoutMs,
    );
  });
  try {
    await Promise.race([step.run(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
