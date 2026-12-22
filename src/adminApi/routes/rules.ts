import type { FastifyInstance } from "fastify";

import { DEFAULT_GROUP_ID } from "../../modules/rules/groupConfig.js";
import { badRequest } from "../errors.js";
import {
  bodyOf,
  queryOf,
  requireString,
  requireText,
  stringItems,
} from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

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
    const readers = requireSource(options.readers, "数据源未装配（缺少数据库）。");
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
      "规则覆盖率数据源未装配（只读巡检模式 / 未装配规则存储）。",
    );
    return overrides();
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
      throw badRequest("需要 words（要加 / 要删的词，至少一个）。");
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
