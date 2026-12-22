import type { FastifyInstance } from "fastify";

import { badRequest } from "../errors.js";
import { bodyOf, paramsOf, requireText } from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

/** 平台配置（平台超管 240）。 */
export function registerSettingsRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  /** 可改的热改项 + `.env` 只读项；密钥类**只回「配没配」**，值永远不经过浏览器。 */
  app.get("/api/settings", async (request) => {
    (await ctx.readScope(request)).requirePlatform();
    return requireSource(
      ctx.options.settingsProvider?.(),
      "本进程没有内存态配置存储（只读巡检模式 / 未装配）：请用机器人进程内的管理监听口查看。",
    );
  });

  /** 改一项热改配置：校验 → 落库 → 立即生效，并写审计。 */
  app.put("/api/settings", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    const key = requireText(
      body.key,
      "需要 key（配置项名，见 GET /api/settings）。",
    );
    if (!["string", "number", "boolean"].includes(typeof body.value)) {
      throw badRequest("value 必须是字符串 / 数字 / 布尔。");
    }
    const setting = await writers.updateSetting(
      key,
      String(body.value),
      ctx.actorOf(request),
    );
    return { ok: true, setting };
  });

  /** 恢复成启动默认值。 */
  app.delete("/api/settings/:key", async (request) => {
    const writers = ctx.writers();
    const key = requireText(paramsOf<"key">(request).key, "需要配置项名。");
    const setting = await writers.clearSetting(key, ctx.actorOf(request));
    return { ok: true, setting };
  });
}
