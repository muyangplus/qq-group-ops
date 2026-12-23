import type { FastifyInstance } from "fastify";

import { badRequest } from "../errors.js";
import { bodyOf, optionalDays, queryOf, requireText, textOf } from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

/** 权限授予与身份映射（平台超管 240）。 */
export function registerPermissionRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  const { options } = ctx;

  /** 与 `/perm list` 同一份数据：全局超管 + 选定群的群超管 / 群管理员 / 审核员。 */
  app.get("/api/permissions", async (request) => {
    const permissions = requireSource(
      options.readers?.permissions,
      "权限数据源未装配（只读巡检模式）。",
    );
    (await ctx.readScope(request)).requirePlatform();
    return permissions({ group: textOf(queryOf(request).group) });
  });

  /**
   * 授予 / 撤销：`{ action, role, group?, userId, days? }`，与指令层 `/perm` 同源。
   *
   * `super` 不带群，其余三个角色必须带；回执里的 `members` 是改完之后该角色的名单。
   */
  app.post("/api/permissions", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    const action = textOf(body.action);
    if (action !== "grant" && action !== "revoke") {
      throw badRequest("action 只能是 grant / revoke。");
    }
    const result = await writers.setPermission({
      action,
      role: requireText(
        body.role,
        "需要 role（super / group_super / group_admin / moderator）。",
      ),
      group: textOf(body.group),
      userId: requireText(body.userId, "需要 userId（openid / QQ号 / #短码）。"),
      days: optionalDays(body.days),
      actorId: ctx.actorOf(request),
    });
    return { ok: true, ...result };
  });

  /** 群号 ↔ 群 ID、QQ号 ↔ openid 的**只读**面；绑定仍然只在机器人里做。 */
  app.get("/api/identities", async (request) => {
    const identities = requireSource(
      options.readers?.identities,
      "身份映射数据源未装配。",
    );
    (await ctx.readScope(request)).requirePlatform();
    return identities();
  });
}
