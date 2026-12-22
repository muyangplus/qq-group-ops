import type { FastifyInstance } from "fastify";

import { bodyOf, paramsOf, requireText } from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

/** 班级 / 学院 / 专业别名表（平台超管 240）。 */
export function registerAliasRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  app.get("/api/aliases", async (request) => {
    (await ctx.readScope(request)).requirePlatform();
    const aliases = requireSource(
      ctx.options.readers?.aliases,
      "别名服务未启用（只读巡检模式 / 未装配）。",
    );
    return { aliases: await aliases() };
  });

  /** 新增 / 覆盖：`{ alias, target }`。 */
  app.put("/api/aliases", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    const message = "需要 alias 与 target（都得是非空字符串）。";
    const result = await writers.setAlias({
      alias: requireText(body.alias, message),
      target: requireText(body.target, message),
      actorId: ctx.actorOf(request),
    });
    return { ...result, ok: true };
  });

  app.delete("/api/aliases/:alias", async (request) => {
    const writers = ctx.writers();
    const { alias } = paramsOf<"alias">(request);
    return writers.removeAlias({
      alias: alias.trim(),
      actorId: ctx.actorOf(request),
    });
  });
}
