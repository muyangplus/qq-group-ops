import type { FastifyInstance } from "fastify";

import { badRequest } from "../errors.js";
import {
  bodyOf,
  optionalDays,
  paginate,
  paginateFrom,
  paramsOf,
  queryOf,
  stringOf,
  textOf,
} from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

const PUNISH_ACTIONS = ["release", "mute", "kick", "blacklist"] as const;
type PunishAction = (typeof PUNISH_ACTIONS)[number];

/** 处罚与申诉：平台 240 看全量，其余人带 `group=` 且本群 ≥120；写操作本群 120。 */
export function registerSanctionRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  const { options } = ctx;

  /** 处罚记录：与 `/punish list` 同一份数据。 */
  app.get("/api/punishments", async (request) => {
    const punishments = requireSource(
      options.readers?.punishments,
      "处罚数据源不可用（只读巡检模式 / 缺少数据库）。",
    );
    const query = queryOf(request);
    const group = textOf(query.group);
    const scope = await ctx.readScope(request);
    scope.requireGroupUnlessPlatform(group, "查看全部处罚记录");
    const filters = { group, status: textOf(query.status) };
    const page = options.readers?.punishmentPage;
    return page
      ? paginateFrom((range) => page(filters, range), query)
      : paginate(await punishments(filters), query);
  });

  /** 处罚动作：`release | mute | kick | blacklist`。 */
  app.post("/api/punishments/:code/:action", async (request) => {
    const writers = ctx.writers();
    const { code, action } = paramsOf<"code" | "action">(request);
    if (!isPunishAction(action)) {
      throw badRequest("action 只能是 release | mute | kick | blacklist。");
    }
    const body = bodyOf(request);
    const seconds = parseSeconds(body.seconds);
    if (action === "mute" && seconds === undefined) {
      throw badRequest("修改禁言时长需要 seconds（整数秒；0 = 解除禁言）。");
    }
    const result = await writers.punish({
      code: code.trim(),
      action,
      actorId: ctx.actorOf(request),
      note: stringOf(body.note),
      seconds,
      scope:
        body.scope === "global" || body.scope === "group"
          ? body.scope
          : undefined,
      reason: stringOf(body.reason),
      days: optionalDays(body.days),
    });
    return { ok: result.ok, result };
  });

  /** 申诉队列。 */
  app.get("/api/appeals", async (request) => {
    const appeals = requireSource(
      options.readers?.appeals,
      "申诉数据源不可用（只读巡检模式 / 缺少数据库）。",
    );
    const query = queryOf(request);
    const group = textOf(query.group);
    const scope = await ctx.readScope(request);
    scope.requireGroupUnlessPlatform(group, "查看全部申诉");
    return appeals({ group, status: textOf(query.status) });
  });

  /** 申诉复核：通过 = 撤销该处罚；驳回可带 `note`（默认「已驳回」）。两种结果都会私信申诉人。 */
  app.post("/api/appeals/:code/:decision", async (request) => {
    const writers = ctx.writers();
    const { code, decision } = paramsOf<"code" | "decision">(request);
    if (decision !== "accept" && decision !== "reject") {
      throw badRequest("decision 只能是 accept | reject。");
    }
    const result = await writers.decideAppeal({
      code: code.trim(),
      decision: decision === "accept" ? "accepted" : "rejected",
      actorId: ctx.actorOf(request),
      note: stringOf(bodyOf(request).note),
    });
    return { ok: true, result };
  });
}

function isPunishAction(value: string): value is PunishAction {
  return (PUNISH_ACTIONS as readonly string[]).includes(value);
}

/** 秒数：数字原样收，字符串只认纯数字。 */
function parseSeconds(value: unknown): number | undefined {
  if (typeof value === "number") {
    return value;
  }
  return typeof value === "string" && /^\d+$/u.test(value)
    ? Number.parseInt(value, 10)
    : undefined;
}
