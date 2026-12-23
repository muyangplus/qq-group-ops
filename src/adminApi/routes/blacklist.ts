import type { FastifyInstance } from "fastify";

import {
  bodyOf,
  optionalDays,
  paramsOf,
  queryOf,
  requireText,
  stringOf,
  textOf,
} from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

/** 黑名单：本群 120 / 全局 240。 */
export function registerBlacklistRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  /**
   * 本群一组 + 全局一组。
   *
   * **全局那组只有平台 240 能看到**，看不到时返回 `globalVisible: false`
   * （界面据此说明「权限不够」，而不是显示成「全局没人」）。
   */
  app.get("/api/blacklist", async (request) => {
    const blacklist = requireSource(
      ctx.options.readers?.blacklist,
      "黑名单数据源未装配（只读巡检模式 / 缺少数据库）。",
    );
    const group = requireText(
      queryOf(request).group,
      "需要 ?group=<群 ID>（黑名单是群维度的）。",
    );
    const scope = await ctx.readScope(request);
    scope.requireGroup(group);
    return blacklist(group, { includeGlobal: scope.platform });
  });

  /** 加入：`{ scope, group, userId, reason, days }`；不带 `days` = 永久。 */
  app.post("/api/blacklist", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    const userId = requireText(
      body.userId,
      "需要 userId（QQ号 / #短码 / openid）。",
    );
    const scope = body.scope === "global" ? "global" : "group";
    const result = await writers.addBlacklist({
      scope,
      groupId:
        scope === "group"
          ? requireText(body.group, "本群黑名单需要 group（群 ID）。")
          : undefined,
      userId,
      actorId: ctx.actorOf(request),
      reason: stringOf(body.reason),
      days: optionalDays(body.days),
    });
    return { ok: result.ok, result };
  });

  /** 解除：`?scope=&group=`。 */
  app.delete("/api/blacklist/:userId", async (request) => {
    const writers = ctx.writers();
    const { userId } = paramsOf<"userId">(request);
    const query = queryOf(request);
    const scope = textOf(query.scope) === "global" ? "global" : "group";
    const result = await writers.removeBlacklist({
      scope,
      groupId:
        scope === "group"
          ? requireText(query.group, "本群黑名单需要 ?group=<群 ID>。")
          : textOf(query.group),
      userId: userId.trim(),
      actorId: ctx.actorOf(request),
    });
    return { ok: result.ok, result };
  });
}
