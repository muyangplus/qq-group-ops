import type { FastifyInstance } from "fastify";

import { paramsOf } from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

/** 运维：状态、周期任务、模块健康与部署回滚（全部平台超管 240）。 */
export function registerOpsRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  const { options } = ctx;

  /** 总览（E1-c）：入口给数据库与迁移信息，这里补版本 / 运行时长 / 会话数。 */
  app.get("/api/status", async (request) => {
    (await ctx.readScope(request)).requirePlatform();
    const extra = await options.statusProvider?.();
    return {
      version: options.version ?? "unknown",
      uptimeMs: ctx.uptimeMs(),
      database: extra?.database ?? "unknown",
      migrationIssues: extra?.migrationIssues ?? 0,
      activeTokens: extra?.activeTokens ?? 0,
      sessions: ctx.sessions.size,
    };
  });

  /** 周期任务监测：统一扫描周期 + 每个任务的上次 / 下次执行 + 部署监测的待重启状态。 */
  app.get("/api/tasks", async (request) => {
    (await ctx.readScope(request)).requirePlatform();
    return requireSource(
      options.tasksProvider?.(),
      "本进程没有周期任务调度器（只读巡检模式 / 未装配）：请用机器人进程内的管理监听口查看。",
    );
  });

  /** 进程细节 + 模块健康 + 写队列 + 迁移问题 + 恢复现场。 */
  app.get("/api/health", async (request) => {
    (await ctx.readScope(request)).requirePlatform();
    const health = requireSource(
      options.readers?.health,
      "本进程没有运行时状态（只读巡检模式 / 未装配）：请用机器人进程内的管理监听口查看。",
    );
    return health();
  });

  /**
   * 重试加载一个降级模块：与机器人 `/status proc` 的「重试加载」同一个领域入口，**幂等**。
   *
   * 仍失败不是 HTTP 错误：`ok: false` + `result.module.error` 如实回原因。
   */
  app.post("/api/health/modules/:key/retry", async (request) => {
    const writers = ctx.writers();
    const { key } = paramsOf<"key">(request);
    const result = await writers.retryModule(key.trim(), ctx.actorOf(request));
    return { ok: result.recovered, result };
  });

  /**
   * 回滚到上一个版本（ADR-0065 第 3 条）：与机器人 `/status proc` 的「回滚上一版」同一个入口。
   *
   * 「没得回滚」不是 HTTP 错误，用 `ok: false` 如实回。
   */
  app.post("/api/deploy/rollback", async (request) => {
    const result = await ctx.writers().rollbackDeploy(ctx.actorOf(request));
    return { ok: result.ok, result };
  });
}
