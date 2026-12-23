import type { FastifyInstance } from "fastify";

import { ACTIVITY_SETTING_FIELDS } from "../../modules/activity/activitySettings.js";
import type { AdminApiActivityAction } from "../contract/index.js";
import { badRequest } from "../errors.js";
import {
  bodyOf,
  paginate,
  paramsOf,
  queryOf,
  requireString,
  requireText,
  sendCsv,
  textOf,
} from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

const ACTIVITY_ACTIONS: readonly AdminApiActivityAction[] = [
  "open",
  "close",
  "cancel",
];

/** 活动：写操作按活动所属群判本群 130。 */
export function registerActivityRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  /** 列表：可按群 / 状态过滤 + 分页；非平台超管只看得见自己的群（120 起）。 */
  app.get("/api/activities", async (request) => {
    const readers = requireSource(
      ctx.options.readers,
      "数据源未装配（缺少数据库）。",
    );
    const query = queryOf(request);
    const group = textOf(query.group);
    const status = textOf(query.status);
    const scope = await ctx.readScope(request);
    const visible = scope.visible(await readers.activities());
    return paginate(
      visible.filter(
        (item) =>
          (group === undefined || item.groupId === group) &&
          (status === undefined || item.status === status),
      ),
      query,
    );
  });

  /** 字段目录：给「改活动字段」的表单渲染用。静态清单、不含数据，只要求登录。 */
  app.get("/api/activities/fields", async () => ({
    fields: ACTIVITY_SETTING_FIELDS,
  }));

  /** 新建（只建草稿）：`{ group, title }`。 */
  app.post("/api/activities", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    const message = "需要 group 与 title（标题不能为空）。";
    const result = await writers.createActivity({
      groupId: requireText(body.group, message),
      title: requireText(body.title, message),
      actorId: ctx.actorOf(request),
    });
    return { ok: true, ...result };
  });

  /** 改字段：`{ field, value }`，写法与 `/activity set` 相同（含中文别名、`clear` 清空）。 */
  app.put("/api/activities/:code", async (request) => {
    const writers = ctx.writers();
    const { code } = paramsOf<"code">(request);
    const body = bodyOf(request);
    const result = await writers.updateActivity({
      code: code.trim(),
      field: requireText(
        body.field,
        "需要 field（活动字段名，写法同 /activity set，例如 capacity / 名额）。",
      ),
      value: requireString(body.value, "value 必须是字符串（清空用 clear）。"),
      actorId: ctx.actorOf(request),
    });
    return { ok: true, ...result };
  });

  /** 绑定发布群：`{ group }`。 */
  app.post("/api/activities/:code/groups", async (request) => {
    const writers = ctx.writers();
    const { code } = paramsOf<"code">(request);
    const result = await writers.bindActivityGroup({
      code: code.trim(),
      groupId: requireText(
        bodyOf(request).group,
        "需要 group（要绑定的群 ID）。",
      ),
      actorId: ctx.actorOf(request),
    });
    return { ok: true, ...result };
  });

  /** 解绑发布群。 */
  app.delete("/api/activities/:code/groups/:group", async (request) => {
    const writers = ctx.writers();
    const { code, group } = paramsOf<"code" | "group">(request);
    const result = await writers.unbindActivityGroup({
      code: code.trim(),
      groupId: group.trim(),
      actorId: ctx.actorOf(request),
    });
    return { ok: true, ...result };
  });

  /** 复制成新草稿：`{ title? }`。 */
  app.post("/api/activities/:code/copy", async (request) => {
    const writers = ctx.writers();
    const { code } = paramsOf<"code">(request);
    const result = await writers.copyActivity({
      code: code.trim(),
      title: textOf(bodyOf(request).title),
      actorId: ctx.actorOf(request),
    });
    return { ok: true, ...result };
  });

  /** 生成分享链接（会请求 QQ）。 */
  app.post("/api/activities/:code/share", async (request) => {
    const writers = ctx.writers();
    const { code } = paramsOf<"code">(request);
    const result = await writers.shareActivity({
      code: code.trim(),
      actorId: ctx.actorOf(request),
    });
    return { ok: true, ...result };
  });

  /** 状态：`open | close | cancel`；`open` 可带 `{ sendCards: true }`，同时往发布群发卡片；`cancel` 可带 `{ notify: true }`，私信报名的人。 */
  app.post("/api/activities/:code/:action", async (request) => {
    const writers = ctx.writers();
    const { code, action } = paramsOf<"code" | "action">(request);
    if (!isActivityAction(action)) {
      throw badRequest("动作只能是 open / close / cancel。");
    }
    const { sendCards, notify } = bodyOf(request);
    for (const [name, value] of Object.entries({ sendCards, notify })) {
      if (value !== undefined && typeof value !== "boolean") {
        throw badRequest(`${name} 只能是 true 或 false。`);
      }
    }
    const result = await writers.setActivityStatus(
      code,
      action,
      ctx.actorOf(request),
      {
        sendCards: action === "open" && sendCards === true,
        notify: action === "cancel" && notify === true,
      },
    );
    return { ok: true, ...result };
  });

  /** 名单 CSV：默认**脱敏**（清空学号 / 班级 / 学院），`?full=1` 才带隐私列。 */
  app.get("/api/activities/:code/export.csv", async (request, reply) => {
    const writers = ctx.writers();
    const { code } = paramsOf<"code">(request);
    const file = await writers.exportActivityCsv(code, ctx.actorOf(request), {
      full: textOf(queryOf(request).full) === "1",
    });
    return sendCsv(reply, file);
  });
}

function isActivityAction(value: string): value is AdminApiActivityAction {
  return (ACTIVITY_ACTIONS as readonly string[]).includes(value);
}
