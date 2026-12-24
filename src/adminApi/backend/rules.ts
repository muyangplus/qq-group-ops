import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import { DEFAULT_GROUP_ID } from "../../modules/rules/groupConfig.js";
import { describeScheduleTime, type RuleSchedule } from "../../modules/rules/ruleSchedules.js";
import { describeSchedules } from "../../modules/rules/ruleScheduleText.js";
import type { GroupConfigOverride } from "../../modules/rules/groupConfigCore.js";
import {
  RULE_FIELD_LABELS,
  parseRuleSetting,
  ruleFieldLabel,
} from "../../modules/rules/ruleFormat.js";
import type {
  AdminApiRuleKeywordsResult,
  AdminApiRuleOverridesView,
  AdminApiRuleUpdateResult,
  AdminApiRulesReaders,
  AdminApiRulesView,
  AdminApiRulesWriters,
} from "../contract/index.js";
import { badRequest, notFound } from "../errors.js";
import { requireService, truncate, type AdminApiBackendContext } from "./context.js";
import {
  planKeywordAdditions,
  planKeywordRemovals,
  summarizeKeywordChange,
} from "./ruleKeywords.js";
import { createRuleTrial } from "./ruleTrial.js";

const log = getLogger("admin-api");

/** 一次最多改多少项规则。 */
const RULE_UPDATES_MAX = 20;

const NO_HISTORY = "这个进程没有规则改动记录（只读巡检模式）。";

type RuleUpdate = { field: string; value: string };
type RuleOverride = ReturnType<typeof parseRuleSetting>;

export function createRulesBackend(
  ctx: AdminApiBackendContext,
): AdminApiRulesReaders & AdminApiRulesWriters {
  const {
    deps,
    entities,
    audit,
    requireGroupAdmin,
    requireGlobalSuperAdmin,
  } = ctx;

  /**
   * 规则写入的公共前置：门槛（本群 130 / 全局 240，与指令层 `canManageRules` 同口径）+ 群 id 非空。
   *
   * 改字段、关键词增删与「恢复继承」都先过它。
   */
  const requireRuleTarget = (actorId: string, rawGroupId: string): string => {
    const groupId = rawGroupId.trim();
    if (groupId.length === 0) {
      throw badRequest("缺少 group（群 ID；全局用 __default__）。");
    }
    if (groupId === DEFAULT_GROUP_ID) {
      requireGlobalSuperAdmin(actorId, "修改全局规则");
    } else {
      requireGroupAdmin(actorId, groupId, "修改群规则");
    }
    return groupId;
  };

  /** 规则视图（覆盖行 + 生效值）：`/api/rules` 与规则写端点的 diff 共用同一份口径。 */
  const rulesViewOf = async (groupId: string): Promise<AdminApiRulesView> => {
    const override = deps.configStore
      .listOverrides()
      .find((row) => row.groupId === groupId);
    const settings = deps.groupSettings
      ? (await deps.groupSettings.findAll())
          .filter((row) => row.groupId === groupId)
          .map((row) => ({ key: row.key, value: row.value }))
      : [];
    const active = deps.configStore.activeSchedule(groupId, ctx.now());
    return {
      groupId,
      group: entities.group(groupId),
      ...(active
        ? {
            activeSchedule: {
              time: describeScheduleTime(active.schedule),
              rules: { ...active.rules },
            },
          }
        : {}),
      override:
        (override as unknown as Record<string, unknown> | undefined) ?? null,
      settings,
      effective: deps.configStore.get(groupId) as unknown as Record<
        string,
        unknown
      >,
    };
  };

  /**
   * 写规则的唯一入口（单字段是「只有一项」的特例）：与机器人 `/rules set` 同一套解析与落库。
   *
   * - **先全部解析、再落库**：任何一项不合法 → 整体 400 + 审计 `rejected`，**不写半套**；
   * - 回执带**逐字段 diff**（生效值的 旧值 → 新值），审计里也是同一份；
   * - 项数有上限：一次点几十个字段已经是误操作，别让一次请求改出半张表。
   */
  const applyRuleUpdates = async (input: {
    group: string;
    updates: readonly RuleUpdate[];
    actorId: string;
  }): Promise<AdminApiRuleUpdateResult> => {
    const { actorId, updates } = input;
    if (updates.length === 0) {
      throw badRequest("至少给一项要改的字段。");
    }
    if (updates.length > RULE_UPDATES_MAX) {
      throw badRequest(
        `一次最多改 ${RULE_UPDATES_MAX} 项（多了请分两次，避免误操作）。`,
      );
    }
    const groupId = requireRuleTarget(actorId, input.group);

    const before = await rulesViewOf(groupId);
    const overrides = updates.map((update) =>
      parseRuleUpdate(groupId, actorId, update),
    );
    // 合成一次写入：改动记录里也是一条，改回去时一起改回
    deps.configStore.setOverride(Object.assign({}, ...overrides) as RuleOverride, {
      actorId,
    });
    const after = await rulesViewOf(groupId);

    const fields = [...new Set(overrides.flatMap(Object.keys))].filter(
      (key) => key !== "groupId",
    );
    const changes = fields.map((field) => ({
      field,
      label: ruleFieldLabel(field),
      before: describeRuleValue(field, ruleValueOf(before, field)),
      after: describeRuleValue(field, ruleValueOf(after, field)),
    }));
    audit({
      groupId,
      actorId,
      action: "admin_api:rule_update",
      reason: `字段=${fields.join(",")} ${changes
        .map((change) => `${change.field}: ${change.before} → ${change.after}`)
        .join("；")}`,
    });
    log.info("admin api rules updated", {
      groupId,
      actorId,
      fields: fields.join(","),
      entries: overrides.length,
    });
    const global = groupId === DEFAULT_GROUP_ID;
    return {
      groupId,
      locale: global ? "global" : "group",
      fields,
      changes,
      message: global
        ? "已更新全局规则（影响所有未单独覆盖的群）。"
        : "已更新群规则。",
    };
  };

  /** 解析一项（不落库）；不合法时写一条 `rejected` 审计并回 400。 */
  const parseRuleUpdate = (
    groupId: string,
    actorId: string,
    { field, value }: RuleUpdate,
  ): RuleOverride => {
    const trimmedField = field.trim();
    if (trimmedField.length === 0) {
      throw badRequest("缺少 field（规则字段名）。");
    }
    try {
      return parseRuleSetting(groupId, trimmedField, value, deps.configStore);
    } catch (error) {
      const message = formatError(error);
      audit({
        groupId,
        actorId,
        action: "admin_api:rule_update",
        ok: false,
        reason: `字段=${trimmedField} 解析失败：${message}`,
      });
      throw badRequest(`规则值不合法：${message}`);
    }
  };

  /** 关键词增删：逐词校验，能改的一次落库，跳过的如实回给界面。 */
  const changeKeywords = (
    input: { groupId: string; words: readonly string[]; actorId: string },
    verb: "加" | "删",
  ): AdminApiRuleKeywordsResult => {
    const { actorId, words } = input;
    const groupId = requireRuleTarget(actorId, input.groupId);
    const current = deps.configStore.get(groupId).keywords;
    const adding = verb === "加";
    const { changed, skipped } = adding
      ? planKeywordAdditions(words, current)
      : planKeywordRemovals(words, current);
    if (changed.length > 0) {
      deps.configStore.setOverride(
        {
          groupId,
          keywords: adding
            ? [...current, ...changed]
            : current.filter((word) => !changed.includes(word)),
        },
        { actorId },
      );
    }
    const keywords = [...deps.configStore.get(groupId).keywords];
    audit({
      groupId,
      actorId,
      action: "admin_api:rule_keywords",
      ok: changed.length > 0,
      reason: truncate(
        `${verb}词=${changed.join(",") || "（无）"} 跳过=${skipped.length}`,
        160,
      ),
    });
    log.info("admin api changed rule keywords", {
      groupId,
      actorId,
      action: adding ? "add" : "remove",
      changed: changed.length,
      skipped: skipped.length,
    });
    return {
      keywords,
      added: adding ? changed : [],
      removed: adding ? [] : changed,
      skipped,
      message: summarizeKeywordChange(
        adding ? "添加" : "删除",
        changed,
        skipped,
        keywords.length,
      ),
    };
  };

  return {
    rules: rulesViewOf,

    /**
     * 规则覆盖率总览（平台超管 240）：哪些群覆盖了哪些字段。
     *
     * 与机器人 `/rules overrides`（`ruleOverridesCard`）**同一个数据源**
     * （`GroupConfigStore.listOverrideSummaries()`），只是这里一次全给、不翻页。
     * 只读巡检模式没有这个内存态服务 → 503。
     */
    ruleOverrides: async (): Promise<AdminApiRuleOverridesView> => {
      const summaries = deps.configStore.listOverrideSummaries();
      const items = summaries.map((summary) => ({
        groupId: summary.groupId,
        group: entities.group(summary.groupId),
        fields: summary.fields as unknown as string[],
        labels: summary.fields.map((field) =>
          ruleFieldLabel(field as string),
        ),
        fieldCount: summary.fields.length,
      }));
      return {
        items,
        totalGroups: items.length,
        totalFields: items.reduce((sum, item) => sum + item.fieldCount, 0),
      };
    },

    ...createRuleTrial(ctx),

    ruleHistory: async (groupId) => {
      const history = requireService(deps.ruleHistory, NO_HISTORY);
      return {
        items: history.list(groupId).map((change) => {
          const { targets, conflicts } = history.planRevert(change);
          return {
            changeId: change.changeId,
            at: change.at.toISOString(),
            actorId: change.actorId,
            ...(change.actorId ? { actor: entities.user(change.actorId) } : {}),
            ...(change.revertOf ? { revertOf: change.revertOf } : {}),
            fields: change.fields.map((item) => ({
              ...item,
              label: ruleFieldLabel(item.field),
            })),
            revert: {
              targets: [...targets].map(([field, to]) => ({ field, to })),
              conflicts: [...conflicts],
            },
          };
        }),
      };
    },

    revertRuleChange: async ({ groupId: rawGroupId, changeId, actorId }) => {
      const history = requireService(deps.ruleHistory, NO_HISTORY);
      const groupId = requireRuleTarget(actorId, rawGroupId);
      const change = history.find(groupId, changeId);
      if (!change) {
        throw notFound("这条改动记录不存在，可能已经过了保留期。");
      }
      const { targets, conflicts } = history.revert(change, actorId);
      const labels = (names: Iterable<string>): string =>
        [...names].map(ruleFieldLabel).join("、");
      if (targets.size === 0) {
        throw badRequest(
          conflicts.length > 0
            ? `没有改回：${labels(conflicts)}后来又改过，请先改回后面的改动。`
            : "现在已经和改动前一样，不用改回。",
        );
      }
      audit({
        groupId,
        actorId,
        action: "admin_api:rule_revert",
        // 只写字段名：值可能是整份词表，改动记录里有
        reason: `改回 ${formatDisplayTime(change.at)} 的改动：${labels(targets.keys())}`,
      });
      log.info("admin api reverted rule change", {
        groupId,
        actorId,
        changeId,
        fields: [...targets.keys()].join(","),
        conflicts: conflicts.length,
      });
      return {
        groupId,
        fields: [...targets.keys()],
        conflicts: [...conflicts],
        message:
          `已改回：${labels(targets.keys())}。` +
          (conflicts.length > 0
            ? `${labels(conflicts)}后来又改过，没有动。`
            : ""),
      };
    },

    updateRule: (group, field, value, actorId) =>
      applyRuleUpdates({ group, updates: [{ field, value }], actorId }),

    updateRules: applyRuleUpdates,

    addRuleKeywords: async (input) => changeKeywords(input, "加"),

    removeRuleKeywords: async (input) => changeKeywords(input, "删"),

    resetRuleFields: async (input) => {
      const groupId = requireRuleTarget(input.actorId, input.groupId);
      const known = new Set(Object.keys(RULE_FIELD_LABELS));
      const unknown = input.fields.filter((field) => !known.has(field));
      if (unknown.length > 0) {
        throw badRequest(`未知规则字段：${unknown.join(", ")}`);
      }
      deps.configStore.clearFields(
        groupId,
        input.fields as Array<keyof GroupConfigOverride>,
        { actorId: input.actorId },
      );
      const overriddenFields = [...deps.configStore.overriddenFields(groupId)].sort();
      audit({
        groupId,
        actorId: input.actorId,
        action: "admin_api:rule_reset",
        reason: `恢复继承（字段）：${input.fields.join(",")}`,
      });
      log.info("admin api reset rule fields", {
        groupId,
        actorId: input.actorId,
        fields: input.fields,
      });
      return {
        groupId,
        scope: "fields",
        fields: [...input.fields],
        overriddenFields,
        message: `已恢复 ${input.fields.length} 个字段的继承（这些字段回落到全局默认）。`,
      };
    },

    resetRuleGroup: async (input) => {
      const groupId = requireRuleTarget(input.actorId, input.groupId);
      deps.configStore.removeOverride(groupId, { actorId: input.actorId });
      audit({
        groupId,
        actorId: input.actorId,
        action: "admin_api:rule_reset",
        reason: "恢复继承（整群重置）",
      });
      log.warn("admin api reset rule group", {
        groupId,
        actorId: input.actorId,
      });
      return {
        groupId,
        scope: "all",
        fields: [],
        overriddenFields: [],
        message:
          groupId === DEFAULT_GROUP_ID
            ? "全局规则已恢复种子默认（所有字段）。"
            : "本群全部覆盖已清空，所有字段回落到全局默认。",
      };
    },
  };
}

/** 规则值在界面上的「当前值」口径（与 `RulesView.currentValue` 一致：覆盖优先，其次生效值）。 */
function ruleValueOf(view: AdminApiRulesView, field: string): unknown {
  const own = view.override?.[field];
  return own !== undefined ? own : view.effective?.[field];
}

/** 规则值的人话（数组按「、」连接；缺省「（未设置）」）。 */
function describeRuleValue(field: string, value: unknown): string {
  if (field === "schedules") {
    return describeSchedules((value ?? []) as RuleSchedule[]);
  }
  if (value === undefined || value === null) {
    return "（未设置）";
  }
  if (Array.isArray(value)) {
    return value.map((item) => String(item)).join("、");
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
