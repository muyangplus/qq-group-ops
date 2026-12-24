import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";

const log = getLogger("crash-guard");

/** 崩溃前最多花多久落库。 */
const FLUSH_TIMEOUT_MS = 5_000;

type ProcessEvents = Pick<NodeJS.Process, "on">;

/**
 * 进程级兜底。
 *
 * - 漏接的 Promise 错误：记日志继续跑，一处私信没发成不该让所有群都没响应；
 * - 没接住的同步异常：状态可能已经乱了，写完排队的数据就退出，由守护进程拉起。
 */
export function installCrashGuard(options: {
  flush: () => Promise<void>;
  exit: (code: number) => void;
  events?: ProcessEvents;
  flushTimeoutMs?: number;
}): void {
  const events = options.events ?? process;
  let exiting = false;
  events.on("unhandledRejection", (reason: unknown) => {
    log.error("unhandled rejection", describe(reason));
  });
  events.on("uncaughtException", (error: Error) => {
    log.error("uncaught exception", describe(error));
    if (exiting) {
      return;
    }
    exiting = true;
    const giveUp = setTimeout(
      () => options.exit(1),
      options.flushTimeoutMs ?? FLUSH_TIMEOUT_MS,
    );
    options
      .flush()
      .catch((cause: unknown) => {
        log.error("flush before exit failed", { error: formatError(cause) });
      })
      .finally(() => {
        clearTimeout(giveUp);
        options.exit(1);
      });
  });
}

function describe(error: unknown): Record<string, unknown> {
  return {
    error: formatError(error),
    ...(error instanceof Error && error.stack ? { stack: error.stack } : {}),
  };
}
