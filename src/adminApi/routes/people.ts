import type { FastifyInstance } from "fastify";

import type { AdminApiPeopleAccess } from "../contract/index.js";
import type { ReadScope } from "../http/readScope.js";
import { paramsOf, queryOf, requireText } from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

const NOT_WIRED = "成员查询的数据源不可用（只读巡检模式）。";

/** 查人：任何登录者都能用，但只看得到自己够审核员（120）的群里的记录。 */
export function registerPeopleRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  /** 按 QQ号 / 昵称 / `#短码` / openid 找人。 */
  app.get("/api/people", async (request) => {
    const people = requireSource(ctx.options.readers?.people, NOT_WIRED);
    const query = requireText(
      queryOf(request).q,
      "需要 ?q=（QQ号、昵称或 #短码）。",
    );
    const scope = await ctx.readScope(request);
    return { items: await people(query, accessOf(scope)) };
  });

  /** 一个人的全部记录。 */
  app.get("/api/people/:userId", async (request) => {
    const person = requireSource(ctx.options.readers?.person, NOT_WIRED);
    const { userId } = paramsOf<"userId">(request);
    const scope = await ctx.readScope(request);
    return person(userId, accessOf(scope));
  });
}

function accessOf(scope: ReadScope): AdminApiPeopleAccess {
  return { platform: scope.platform, canSee: (groupId) => scope.canSee(groupId) };
}
