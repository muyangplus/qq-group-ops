import type { FastifyInstance } from "fastify";

import { PermissionLevel } from "../../kernel/enums.js";
import { queryOf, sendCsv, textOf } from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";
import { normalizeReportDays } from "../reports.js";

/** 统计报表（E5）。 */
export function registerReportRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  /**
   * 按天 / 按群聚合的四块（群活跃 / 审核量 / 活动报名 / 通知投递）。
   *
   * 平台超管可看全量；其余人必须带 `group=` 且本群 ≥130 ——
   * 报表是「管理动作的汇总」，与名单导出一个档。
   */
  app.get("/api/reports", async (request) => {
    const reports = requireSource(
      ctx.options.readers?.reports,
      "统计报表数据源未装配（只读巡检模式 / 未装配）。",
    );
    const query = queryOf(request);
    const group = textOf(query.group);
    const scope = await ctx.readScope(request);
    scope.requireGroupUnlessPlatform(
      group,
      "能看全量报表",
      PermissionLevel.GroupAdmin,
    );
    return reports({ group, days: reportDays(query.days) });
  });

  /** 报表 CSV：与页面同一份装配，输出长表（`section,metric,bucket,group,value`）。 */
  app.get("/api/reports/export.csv", async (request, reply) => {
    const writers = ctx.writers();
    const query = queryOf(request);
    const file = await writers.exportReportsCsv(ctx.actorOf(request), {
      group: textOf(query.group),
      days: reportDays(query.days),
      full: textOf(query.full) === "1",
    });
    return sendCsv(reply, file);
  });
}

/** `?days=`：缺失 / 非法一律回默认值，合法值夹到 `1..90`。 */
function reportDays(value: unknown): number {
  return normalizeReportDays(
    typeof value === "string" ? Number.parseInt(value, 10) : undefined,
  );
}
