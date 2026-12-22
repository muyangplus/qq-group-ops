import { writeStartupCheckFile } from "../../modules/ops/startupCheck.js";
import { closeLogging, getLogger } from "../../kernel/logger.js";
import type { Persistence } from "../persistence.js";
import type { Runtime } from "../runtimeTypes.js";

const log = getLogger("main");

/**
 * 自检成功（层 4A）：**硬失败**（settings / 数据库 / 建表 / 装配期抛错）由异常表达，
 * 走到这里就说明进程能起来；降级模块与迁移问题只作为信息输出，交给助手带原因去报告
 * （它们已经由层 1/2 兜住，不该拦住升级）。
 */
export async function finishStartupCheck(
  runtime: Runtime,
  persistence: Persistence | undefined,
): Promise<void> {
  const degraded = runtime.health.degraded.map((status) => ({
    module: status.key,
    error: status.error ?? "",
  }));
  const migrationIssues = persistence?.migration.issues ?? [];
  writeStartupCheckFile({
    ok: true,
    mode: runtime.mode,
    database: persistence?.driver ?? "memory",
    degraded,
    migrationIssues,
  });
  log.info("startup check ok", {
    degraded: degraded.map((item) => item.module),
    migrationSteps: migrationIssues.map((issue) => issue.step),
  });
  await runtime.flush();
  await persistence?.close();
  await closeLogging();
  process.exitCode = 0;
}
