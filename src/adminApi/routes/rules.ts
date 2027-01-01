import type { FastifyInstance } from "fastify";

import { PermissionLevel } from "../../kernel/enums.js";
import { DEFAULT_GROUP_ID } from "../../modules/rules/groupConfig.js";
import { displayClock, displayDayStart } from "../../kernel/timeFormat.js";
import { isClockTime, minuteOfDay } from "../../modules/rules/ruleSchedules.js";
import { badRequest } from "../errors.js";
import {
  bodyOf,
  queryOf,
  requireString,
  requireText,
  stringItems,
} from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

const HISTORY_UNAVAILABLE = "规则改动记录不可用（只读巡检模式）。";
const TRY_UNAVAILABLE = "规则测试不可用（只读巡检模式）。";

/** QQ 单条消息再长也到不了这么多字。 */
const TRY_TEXT_MAX = 5000;
const TRY_OFFENSES_MAX = 10;

const NEED_GROUP = "需要 group（群 ID；全局用 __default__）。";

/** 群规则：写操作的门槛都是本群 130 / 全局 240（由写操作判定）。 */
export function registerRuleRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  const { options } = ctx;

  /**
   * 某个群的规则：原始覆盖行 + 合并后的生效值。
   *
   * `group` 用**内部群 ID**，不接受 `#群短码`；全局规则只有平台超管能读，单群要审核员 120。
   */
  app.get("/api/rules", async (request) => {
    const readers = requireSource(options.readers, "数据源不可用（缺少数据库）。");
    const group = requireText(queryOf(request).group, "需要 ?group=<群 ID>。");
    const scope = await ctx.readScope(request);
    if (group === DEFAULT_GROUP_ID) {
      scope.requirePlatform();
    } else {
      scope.requireGroup(group);
    }
    return readers.rules(group);
  });

  /** 覆盖率总览（平台超管 240）：哪些群显式覆盖了哪些字段，与 `/rules overrides` 同一数据源。 */
  app.get("/api/rules/overrides", async (request) => {
    (await ctx.readScope(request)).requirePlatform();
    const overrides = requireSource(
      options.readers?.ruleOverrides,
      "规则覆盖率数据源不可用（只读巡检模式 / 规则存储不可用）。",
    );
    return overrides();
  });

  /** 改动记录：有关键词和正则原文，所以要能改规则的人才能看（本群 130 / 全局 240）。 */
  app.get("/api/rules/history", async (request) => {
    const history = requireSource(options.readers?.ruleHistory, HISTORY_UNAVAILABLE);
    const group = requireText(queryOf(request).group, "需要 ?group=<群 ID>。");
    const scope = await ctx.readScope(request);
    if (group === DEFAULT_GROUP_ID) {
      scope.requirePlatform();
    } else {
      scope.requireGroup(group, PermissionLevel.GroupAdmin);
    }
    return history(group);
  });

  /** 把一条改动改回去：`{ group, changeId }`。 */
  app.post("/api/rules/revert", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    const result = await writers.revertRuleChange({
      groupId: requireText(body.group, NEED_GROUP),
      changeId: requireText(body.changeId, "需要 changeId（改动记录的编号）。"),
      actorId: ctx.actorOf(request),
    });
    return { ok: true, ...result };
  });

  /**
   * 试一试：`{ group, kind: "message" | "join", text, day?, time?, newcomer?, offenses? }`。
   *
   * 只判断、不处理，也不保存输入；用 POST 是为了不让内容出现在网址和访问日志里。
   */
  app.post("/api/rules/try", async (request) => {
    const body = bodyOf(request);
    const groupId = requireText(body.group, NEED_GROUP);
    const scope = await ctx.readScope(request);
    if (groupId === DEFAULT_GROUP_ID) {
      scope.requirePlatform();
    } else {
      scope.requireGroup(groupId);
    }
    const text = requireString(body.text, "需要 text（要试的内容）。");
    if (text.length > TRY_TEXT_MAX) {
      throw badRequest(`最多试 ${TRY_TEXT_MAX} 个字。`);
    }
    const at = parseTryTime(body.day, body.time);
    if (body.kind === "join") {
      const tryJoin = requireSource(options.readers?.tryRuleJoin, TRY_UNAVAILABLE);
      return tryJoin({ groupId, text, at });
    }
    if (body.kind !== "message") {
      throw badRequest("kind 必须是 message 或 join。");
    }
    const tryMessage = requireSource(options.readers?.tryRuleMessage, TRY_UNAVAILABLE);
    const offenses = body.offenses ?? 0;
    if (
      typeof offenses !== "number" ||
      !Number.isInteger(offenses) ||
      offenses < 0 ||
      offenses > TRY_OFFENSES_MAX
    ) {
      throw badRequest(`offenses 必须是 0 到 ${TRY_OFFENSES_MAX} 的整数。`);
    }
    return tryMessage({
      groupId,
      text,
      at,
      newcomer: body.newcomer === true,
      offenses,
    });
  });

  /**
   * 写规则：`{ group, field, value }` 或**一次改多项** `{ group, updates: [{ field, value }] }`。
   *
   * 这里只校验形状；非法值由写操作整体拒绝（不会写半套），回执带逐字段 diff。
   */
  app.put("/api/rules", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    const group = requireText(
      body.group,
      "需要 group（群 ID / #群短码 / 全局用 __default__）。",
    );
    const actorId = ctx.actorOf(request);
    if (body.updates !== undefined) {
      const updates = parseRuleUpdates(body.updates);
      return { ok: true, ...(await writers.updateRules({ group, updates, actorId })) };
    }
    const field = requireText(body.field, "需要 field（规则字段名）。");
    const value = requireString(body.value, "value 必须是字符串（清空用空串）。");
    return {
      ok: true,
      ...(await writers.updateRule(group, field, value, actorId)),
    };
  });

  /** 关键词逐条增删：`{ group, action, words }`。 */
  app.post("/api/rules/keywords", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    const groupId = requireText(body.group, NEED_GROUP);
    const words =
      !Array.isArray(body.words) && typeof body.word === "string"
        ? [body.word]
        : stringItems(body.words);
    if (words.length === 0) {
      throw badRequest("需要 words（要添加或删除的词，至少一个）。");
    }
    const input = { groupId, words, actorId: ctx.actorOf(request) };
    const result =
      body.action === "remove"
        ? await writers.removeRuleKeywords(input)
        : await writers.addRuleKeywords(input);
    return { ...result, ok: true };
  });

  /** 恢复继承（字段级）：`{ group, fields }`。 */
  app.post("/api/rules/reset-fields", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    const groupId = requireText(body.group, NEED_GROUP);
    const fields = stringItems(body.fields);
    if (fields.length === 0) {
      throw badRequest("需要 fields（要恢复继承的字段名，至少一个）。");
    }
    const actorId = ctx.actorOf(request);
    const result = await writers.resetRuleFields({ groupId, fields, actorId });
    return { ok: true, ...result };
  });

  /** 恢复继承（整群）：`{ group }` —— 不可逆，界面要二次确认。 */
  app.post("/api/rules/reset", async (request) => {
    const writers = ctx.writers();
    const groupId = requireText(bodyOf(request).group, NEED_GROUP);
    const actorId = ctx.actorOf(request);
    const result = await writers.resetRuleGroup({ groupId, actorId });
    return { ok: true, ...result };
  });
}

/** 从今天起第一个「星期几的几点」；都不给 = 现在。 */
function parseTryTime(day: unknown, time: unknown): Date | undefined {
  if (day === undefined && time === undefined) {
    return undefined;
  }
  if (typeof day !== "number" || !Number.isInteger(day) || day < 0 || day > 6) {
    throw badRequest("day 必须是 0（周日）到 6（周六）。");
  }
  if (!isClockTime(time)) {
    throw badRequest("time 的格式应为 HH:MM，例如 23:00。");
  }
  const now = new Date();
  const ahead = (day - displayClock(now).weekday + 7) % 7;
  return new Date(
    displayDayStart(now, ahead).getTime() + minuteOfDay(time) * 60_000,
  );
}

function parseRuleUpdates(value: unknown): Array<{ field: string; value: string }> {
  if (!Array.isArray(value)) {
    throw badRequest("updates 必须是数组（[{ field, value }]）。");
  }
  if (value.length === 0) {
    throw badRequest("updates 不能为空（至少一项）。");
  }
  return value.map((entry: unknown, index) => {
    const row = (
      typeof entry === "object" && entry !== null ? entry : {}
    ) as Record<string, unknown>;
    return {
      field: requireText(
        row.field,
        `updates[${index}] 缺少 field（规则字段名）。`,
      ),
      value: requireString(
        row.value,
        `updates[${index}].value 必须是字符串（清空用空串）。`,
      ),
    };
  });
}
