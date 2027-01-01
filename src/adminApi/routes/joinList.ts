import type { FastifyInstance } from "fastify";

import { PermissionLevel } from "../../kernel/enums.js";
import type { JoinListEntry } from "../../modules/join/joinListRepository.js";
import { badRequest } from "../errors.js";
import { bodyOf, queryOf, requireText } from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

const NEED_GROUP = "需要 group（群 ID）。";

/** 入群名单：本群群管理员 130；审核员只在待审批里看到核对结果。 */
export function registerJoinListRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  app.get("/api/join/list", async (request) => {
    const groupId = requireText(queryOf(request).group, NEED_GROUP);
    (await ctx.readScope(request)).requireGroup(
      groupId,
      PermissionLevel.GroupAdmin,
    );
    const joinList = requireSource(
      ctx.options.readers?.joinList,
      "入群名单不可用（只读巡检模式）：请使用机器人进程内的管理监听口查看。",
    );
    return joinList(groupId);
  });

  /** 整份替换：`{ group, entries: [{ name, className? }], keepDays }`。 */
  app.put("/api/join/list", async (request) => {
    const body = bodyOf(request);
    return ctx.writers().replaceJoinList({
      groupId: requireText(body.group, NEED_GROUP),
      entries: entriesOf(body.entries),
      keepDays: Number(body.keepDays),
      actorId: ctx.actorOf(request),
    });
  });

  /** 改删除时间：`{ group, keepDays }`，从现在算起。 */
  app.put("/api/join/list/expiry", async (request) => {
    const body = bodyOf(request);
    return ctx.writers().keepJoinList({
      groupId: requireText(body.group, NEED_GROUP),
      keepDays: Number(body.keepDays),
      actorId: ctx.actorOf(request),
    });
  });

  app.delete("/api/join/list", async (request) =>
    ctx.writers().removeJoinList({
      groupId: requireText(queryOf(request).group, NEED_GROUP),
      actorId: ctx.actorOf(request),
    }),
  );
}

function entriesOf(value: unknown): JoinListEntry[] {
  if (!Array.isArray(value)) {
    throw badRequest("需要 entries（名单，每项写 name 和 className）。");
  }
  return value.map((item: unknown, index) => {
    const { name, className = "" } = (item ?? {}) as Record<string, unknown>;
    if (typeof name !== "string" || typeof className !== "string") {
      throw badRequest(`第 ${index + 1} 行格式不正确：必须包含 name，className 可省略。`);
    }
    return { name, className };
  });
}
