import type { FastifyInstance } from "fastify";

import { badRequest } from "../errors.js";
import {
  bodyOf,
  paramsOf,
  queryOf,
  requireText,
  stringOf,
  textOf,
} from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

/** 举报和意见：平台 240 看全量，其余人带 `group=` 且本群 ≥120；开关要本群 130。 */
export function registerFeedbackRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  /** 针对看的人自己的举报不会出现在列表里。 */
  app.get("/api/feedback", async (request) => {
    const feedback = requireSource(
      ctx.options.readers?.feedback,
      "举报与意见箱不可用（只读巡检模式）：请使用机器人进程内的管理监听口查看。",
    );
    const query = queryOf(request);
    const group = textOf(query.group);
    const scope = await ctx.readScope(request);
    scope.requireGroupUnlessPlatform(group, "查看全部群的举报与意见");
    const view = await feedback({
      group,
      status: textOf(query.status),
      viewerId: request.adminSession?.userId,
    });
    return {
      ...view,
      enabledGroups: view.enabledGroups.filter((groupId) =>
        scope.canSee(groupId),
      ),
    };
  });

  /** 处理：`done` = 已处理，`dismiss` = 不处理；可带 `note`，只给审核员看。 */
  app.post("/api/feedback/:code/:decision", async (request) => {
    const writers = ctx.writers();
    const { code, decision } = paramsOf<"code" | "decision">(request);
    if (decision !== "done" && decision !== "dismiss") {
      throw badRequest("decision 只能是 done | dismiss。");
    }
    return writers.decideFeedback({
      code,
      decision: decision === "done" ? "done" : "dismissed",
      note: stringOf(bodyOf(request).note),
      actorId: ctx.actorOf(request),
    });
  });

  /** 开关：`{ group, enabled }`。 */
  app.put("/api/feedback/box", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    if (typeof body.enabled !== "boolean") {
      throw badRequest("需要 enabled（true / false）。");
    }
    return writers.setFeedbackBox({
      groupId: requireText(body.group, "需要 group（群 ID）。"),
      enabled: body.enabled,
      actorId: ctx.actorOf(request),
    });
  });
}
