import { formatError } from "./errors.js";
import { getLogger } from "./logger.js";

const log = getLogger("background-tasks");

/** 停机时最多等后台任务多久（毫秒）：正好覆盖一次 QQ 接口超时。 */
export const DEFAULT_DRAIN_TIMEOUT_MS = 10_000;

const running = new Set<Promise<void>>();

/**
 * 不让调用方等的收尾工作（例如处理完申诉后逐个私信通知）。
 *
 * 只用于「失败也不影响结论」的步骤：失败记日志，不会变成未处理拒绝。
 * 停机前由 `drainBackgroundTasks()` 等它们做完，免得通知发到一半进程就退了。
 */
export function runInBackground(label: string, task: () => Promise<void>): void {
  const promise = Promise.resolve()
    .then(task)
    .catch((error: unknown) => {
      log.error("background task failed", { label, error: formatError(error) });
    })
    .finally(() => {
      running.delete(promise);
    });
  running.add(promise);
}

/** 等正在跑的后台任务做完；超时就放弃等待并记日志。 */
export async function drainBackgroundTasks(
  timeoutMs: number = DEFAULT_DRAIN_TIMEOUT_MS,
): Promise<void> {
  if (running.size === 0) {
    return;
  }
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  const outcome = await Promise.race([Promise.all(running), timeout]);
  clearTimeout(timer);
  if (outcome === "timeout") {
    log.warn("background tasks still running, giving up", {
      count: running.size,
      timeoutMs,
    });
  }
}
