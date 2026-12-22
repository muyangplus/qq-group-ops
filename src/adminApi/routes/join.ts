import type { FastifyInstance } from "fastify";

import {
  bodyOf,
  paginate,
  paramsOf,
  queryOf,
  requireText,
  stringOf,
  textOf,
} from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

/** 入群申请：待审批列表、通过 / 拒绝、同步官方队列。 */
export function registerJoinRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  /**
   * 待审批申请：可按群过滤 + 分页。
   *
   * 非平台超管只看得到**自己够审核员（120）的群**（与指令层 `/pending` 同口径）；
   * 通过 / 拒绝另外要群管理员 130（由写操作判定）。
   */
  app.get("/api/pending", async (request) => {
    const readers = requireSource(
      ctx.options.readers,
      "数据源未装配（缺少数据库）。",
    );
    const query = queryOf(request);
    const group = textOf(query.group);
    const scope = await ctx.readScope(request);
    const visible = scope.visible(await readers.pending());
    return paginate(
      visible.filter((item) => group === undefined || item.groupId === group),
      query,
    );
  });

  /** 通过（官方接口成功后才落地本地状态）。 */
  app.post("/api/pending/:requestId/approve", async (request) => {
    const writers = ctx.writers();
    const { requestId } = paramsOf<"requestId">(request);
    const result = await writers.approveJoin(requestId, ctx.actorOf(request));
    return { ok: true, ...result };
  });

  /** 拒绝：请求体 `{ reason }`（可空，空 = 官方默认文案）。 */
  app.post("/api/pending/:requestId/reject", async (request) => {
    const writers = ctx.writers();
    const { requestId } = paramsOf<"requestId">(request);
    const result = await writers.rejectJoin(
      requestId,
      ctx.actorOf(request),
      stringOf(bodyOf(request).reason) ?? "",
    );
    return { ok: true, ...result };
  });

  /** 同步官方入群申请队列（幂等）：与 `/sync` 同一服务，本群 120。 */
  app.post("/api/join/sync", async (request) => {
    const writers = ctx.writers();
    const group = requireText(
      bodyOf(request).group,
      "需要 group（群 ID；同步是群维度的）。",
    );
    const result = await writers.syncJoinRequests(group, ctx.actorOf(request));
    return { ok: true, ...result };
  });
}
