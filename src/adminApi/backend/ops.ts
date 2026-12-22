import { MODULE_KEYS, type ModuleKey } from "../../kernel/health.js";
import { getLogger } from "../../kernel/logger.js";
import type {
  AdminApiOpsReaders,
  AdminApiOpsWriters,
  AdminApiTasksView,
} from "../contract/index.js";
import { badRequest } from "../errors.js";
import { requireService, truncate, type AdminApiBackendContext } from "./context.js";
import { healthViewOf } from "./healthView.js";
import type { AdminApiBackend } from "./types.js";

const log = getLogger("admin-api");

export function createOpsBackend(
  ctx: AdminApiBackendContext,
): AdminApiOpsReaders & AdminApiOpsWriters &
  Pick<AdminApiBackend, "status" | "tasks"> {
  const { deps, audit, requireGlobalSuperAdmin } = ctx;

  return {
    status: async () => ({
      database: deps.database ?? "unknown",
      migrationIssues: deps.migrationIssues ?? 0,
      activeTokens: (await deps.adminTokens?.countActive()) ?? 0,
    }),

    tasks: (): AdminApiTasksView | undefined => {
      const state = deps.tickTasks?.();
      if (!state) {
        return undefined;
      }
      const pending = deps.deploy?.pending();
      return {
        intervalMs: state.intervalMs,
        started: state.started,
        tasks: state.tasks,
        ...(pending !== undefined
          ? {
              deploy: {
                targetVersion: pending.targetVersion,
                currentVersion: pending.currentVersion,
                detectedAt: pending.detectedAt,
                deadlineAt: pending.deadlineAt,
              },
            }
          : {}),
      };
    },

    health: async () => healthViewOf(deps),

    /**
     * 重试加载一个降级模块（运维写，平台超管 240）。
     *
     * 与机器人 `/status proc` 的「重试加载」按钮**同一个入口**（`HealthRegistry.retry`，
     * 见 `adminCommands.moduleRetryCard`）：只重跑该模块的 `load()` —— 幂等、不动业务数据、
     * 不重启进程。修好数据 / 环境后一次点击就能恢复该功能域。
     */
    retryModule: async (key, actorId) => {
      requireGlobalSuperAdmin(actorId, "重试加载模块");
      const health = requireService(
        deps.health?.(),
        "模块健康注册表未装配（只读巡检模式 / 内存模式）：请用机器人进程内的管理监听口重试。",
      );
      const moduleKey = key.trim();
      if (!(MODULE_KEYS as readonly string[]).includes(moduleKey)) {
        throw badRequest(
          `未知模块：${moduleKey.length > 0 ? moduleKey : "（空）"}。可用：${MODULE_KEYS.join(" / ")}`,
        );
      }
      const before = health.statusOf(moduleKey as ModuleKey);
      const after = await health.retry(moduleKey as ModuleKey);
      const recovered = after.state === "ready";
      const reason =
        `模块=${after.key}(${after.label}) ${before.state}` +
        `${before.error !== undefined ? `(${truncate(before.error, 80)})` : ""} → ${after.state}` +
        `${after.error !== undefined ? `(${truncate(after.error, 80)})` : ""}`;
      audit({
        actorId,
        action: "admin_api:module_retry",
        ok: recovered,
        reason,
      });
      log.info("admin api retried module", {
        module: after.key,
        actorId,
        before: before.state,
        after: after.state,
      });
      return {
        module: {
          key: after.key,
          label: after.label,
          state: after.state,
          ...(after.error !== undefined ? { error: after.error } : {}),
        },
        recovered,
        message: recovered
          ? `「${after.label}」已重新加载成功，功能立即恢复，不用重启进程。`
          : `「${after.label}」仍然起不来：${after.error ?? "未知原因"}。修好数据 / 环境后可再试一次。`,
      };
    },

    /**
     * 回滚到上一个版本（ADR-0065 第 3 条；平台超管 240）。
     *
     * 与机器人 `/status proc` 卡片上的「回滚上一版」是**同一个安装器实例**：
     * 重新应用 `data/packages/` 里的上一个包（同一套指纹自证 → 整目录替换 → 重启钩子），
     * 不在这里重复实现「怎么换文件」。回执写 `vX → vY`，审计记 `admin_api:deploy_rollback`。
     */
    rollbackDeploy: async (actorId) => {
      requireGlobalSuperAdmin(actorId, "回滚到上一版本");
      const installer = requireService(
        deps.installer,
        "包安装器未装配（只读巡检模式 / 内存模式）：回滚请在机器人进程内的管理监听口或 `/status proc` 操作。",
      );
      const target = installer.rollbackTarget();
      if (!target) {
        audit({
          actorId,
          action: "admin_api:deploy_rollback",
          ok: false,
          reason: "没有可回滚的上一个版本（deploy-state 无 previousVersion 或归档里没有该包）",
        });
        return {
          ok: false,
          fromVersion: installer.appliedVersion(),
          toVersion: "",
          message: "没有可回滚的上一个版本。",
        };
      }
      const result = await installer.rollback();
      audit({
        actorId,
        action: "admin_api:deploy_rollback",
        ok: result.ok,
        reason: result.ok
          ? `回滚 v${target.currentVersion} → v${target.version}`
          : `回滚 v${target.currentVersion} → v${target.version} 失败：${truncate(result.message, 120)}`,
      });
      log.warn("admin api deploy rollback", {
        actorId,
        from: target.currentVersion,
        to: target.version,
        ok: result.ok,
      });
      return {
        ok: result.ok,
        fromVersion: target.currentVersion,
        toVersion: result.ok ? target.version : "",
        message: result.message,
      };
    },
  };
}
