import type { FastifyInstance } from "fastify";

import { filterAuditRecords, parseAuditBound } from "../auditFilters.js";
import { badRequest } from "../errors.js";
import { paginate, paginateFrom, queryOf, sendCsv, textOf } from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";
import { formatError } from "../../kernel/errors.js";

/** 审计：查询与导出。 */
export function registerAuditRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  /**
   * 按群 / 操作人 / 操作对象 / 动作 / 状态 / 时间范围过滤 + 分页（筛选口径见 `auditFilters.ts`）。
   *
   * 全量只有平台超管能看；其余人必须带 `group=` 且本群 ≥120（与 `/audit` 一致）。
   */
  app.get("/api/audit", async (request) => {
    const reader = requireSource(
      ctx.options.auditReader,
      "审计数据源未装配（缺少数据库）。",
    );
    const query = queryOf(request);
    const group = textOf(query.group);
    const from = auditBound(query.from, "from");
    const to = auditBound(query.to, "to");
    const scope = await ctx.readScope(request);
    scope.requireGroupUnlessPlatform(group, "能查全量审计");

    const filters = {
      group,
      actor: textOf(query.actor),
      target: textOf(query.target),
      action: textOf(query.action),
      status: textOf(query.status),
      from,
      to,
    };
    const { page } = reader;
    return page
      ? paginateFrom((range) => page(filters, range), query)
      : paginate(filterAuditRecords(await reader.list(), filters), query);
  });

  /**
   * 导出 CSV：与 `/export audit` 同口径（本群 130；不带 `group=` 的全量要平台 240）。
   *
   * `?full=1` 不脱敏；**只认 `group` / `full`**，不跟随上面那组筛选。
   */
  app.get("/api/audit/export.csv", async (request, reply) => {
    const writers = ctx.writers();
    const query = queryOf(request);
    const file = await writers.exportAuditCsv(ctx.actorOf(request), {
      group: textOf(query.group),
      full: textOf(query.full) === "1",
    });
    return sendCsv(reply, file);
  });
}

/** 时间参数；坏值回 400（**不静默忽略**，否则会以为筛了其实没筛）。 */
function auditBound(value: unknown, bound: "from" | "to"): Date | undefined {
  const raw = textOf(value);
  if (raw === undefined) {
    return undefined;
  }
  try {
    return parseAuditBound(raw, bound);
  } catch (error) {
    throw badRequest(formatError(error));
  }
}
