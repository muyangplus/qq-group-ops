import type { FastifyInstance } from "fastify";

import type {
  AdminApiDeliveriesView,
  AdminApiDeliveryItem,
} from "../contract/index.js";
import { badRequest } from "../errors.js";
import {
  bodyOf,
  paginate,
  queryOf,
  requireText,
  textOf,
} from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

/** 通知：话题门槛、订阅关系、投递记录与测试卡。 */
export function registerNotifyRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  const { options } = ctx;

  /** 话题概览（平台超管 240）：门槛与订阅人数。 */
  app.get("/api/notify/topics", async (request) => {
    const readers = requireSource(options.readers, "数据源未装配（缺少数据库）。");
    (await ctx.readScope(request)).requirePlatform();
    return { topics: await readers.notifyTopics() };
  });

  /** 投递记录：排查「我说了怎么没通知」。平台 240 看全量，其余人带 `group=` 且本群 ≥120。 */
  app.get("/api/notify/deliveries", async (request): Promise<AdminApiDeliveriesView> => {
    const deliveries = requireSource(
      options.readers?.deliveries,
      "投递记录数据源未装配（只读巡检模式 / 缺少数据库）。",
    );
    const query = queryOf(request);
    const group = textOf(query.group);
    const scope = await ctx.readScope(request);
    scope.requireGroupUnlessPlatform(group, "能看全量投递记录");
    const all = await deliveries({ group, status: textOf(query.status) });
    return { ...paginate(all, query), counts: countByStatus(all) };
  });

  /**
   * 订阅关系（平台超管 240）：订没订、订的哪个范围、**现在的角色还够不够门槛**。
   *
   * 订阅是个人偏好，这里**只读**，改仍在机器人里用 `/notify`。
   */
  app.get("/api/notify/subscriptions", async (request) => {
    (await ctx.readScope(request)).requirePlatform();
    const subscriptions = requireSource(
      options.readers?.notifySubscriptions,
      "订阅关系数据源未装配（只读巡检模式 / 推送服务未启用）。",
    );
    const query = queryOf(request);
    const view = await subscriptions({
      topic: textOf(query.topic),
      group: textOf(query.group),
      userId: textOf(query.user),
      ineligibleOnly: textOf(query.ineligible) === "1",
    });
    return {
      counts: view.counts,
      ...paginate(view.items, query),
      total: view.total,
    };
  });

  /**
   * 改话题门槛：`{ topic, level }`（平台超管 240）。
   *
   * 数值口径与指令层一致：`-1` = 不限、`110`–`140` 群内轴、`210`–`240` 平台轴。
   */
  app.put("/api/notify/levels", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    const topic = requireText(
      body.topic,
      "需要 topic（话题名，见 GET /api/notify/topics）。",
    );
    const result = await writers.setNotifyLevel({
      topic,
      level: parseLevel(body.level),
      actorId: ctx.actorOf(request),
    });
    return { ok: true, ...result };
  });

  /** 所有话题门槛恢复默认（平台超管 240）。 */
  app.post("/api/notify/levels/reset", async (request) => {
    const result = await ctx.writers().resetNotifyLevels(ctx.actorOf(request));
    return { ok: true, ...result };
  });

  /**
   * 给自己发测试卡：任何登录管理员都能用。
   *
   * **只发给自己**（收件人取会话，不接受请求体指定），所以不需要额外门槛。
   * 私信发不出去时返回 `ok: false` 与原因。
   */
  app.post("/api/notify/test", async (request) => {
    const result = await ctx.writers().sendNotifyTest({
      userId: ctx.actorOf(request),
      groupId: textOf(bodyOf(request).group),
    });
    return { ok: result.ok, result };
  });
}

function parseLevel(value: unknown): number {
  const level =
    typeof value === "string" && /^-?\d+$/u.test(value)
      ? Number.parseInt(value, 10)
      : value;
  if (typeof level !== "number" || !Number.isInteger(level)) {
    throw badRequest(
      "level 必须是整数（-1 = 不限、110–140 群内档、210–240 平台档）。",
    );
  }
  return level;
}

/** 按状态汇总，数量多的在前（一眼看「失败多少」）。 */
function countByStatus(
  items: readonly AdminApiDeliveryItem[],
): Array<{ status: string; count: number }> {
  const counts = new Map<string, number>();
  for (const { status } of items) {
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([status, count]) => ({ status, count }))
    .sort((left, right) => right.count - left.count);
}
