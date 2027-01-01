import { extractPageToken } from "../../bot/callbackData.js";
import { resolveGroupScope } from "../../bot/groupScope.js";
import {
  type CommandResult,
  isGlobalTarget,
  normalize,
} from "../../bot/commandKit.js";
import { PermissionLevel } from "../../kernel/enums.js";
import type { RulesContext } from "./context.js";
import { DEFAULT_GROUP_ID } from "./groupConfigCore.js";
import {
  addRuleEntry,
  deleteRuleEntry,
  type RuleEdit,
  setRule,
} from "./ruleEdits.js";
import { canManageGlobalRules } from "./ruleAccess.js";
import { resetAllRulesCard, resetRulePageCard } from "./ruleActions.js";
import { RULE_PANEL_FIELDS } from "./ruleFields.js";
import { RULES_PANEL_USAGE } from "./ruleUsage.js";
import { ruleOverridesCard, rulesCard } from "./ruleOverviewCards.js";
import { rulesPanelCard } from "./rulePanels.js";

export * from "./ruleActions.js";
export { ruleOverridesCard, rulesCard } from "./ruleOverviewCards.js";
export { rulesPanelCard } from "./rulePanels.js";

/** `/rules` 指令：识别动作与目标群，具体修改在 `ruleEdits.ts`，卡片在 `rule*Cards / *Panels`。 */

const SET_GROUP_REQUIRED =
  "私信中设置规则需要提供已绑定的群号或 #群短码。用法：/rules set <群号|#群短码> <字段> <值>";
const ENTRY_GROUP_REQUIRED =
  "私信中需要提供已绑定的群号或 #群短码：/rules add <群号|#群短码> keyword <词>";
const KEYWORD_GROUP_REQUIRED =
  "私信中需要提供已绑定的群号或 #群短码：/rules keyword <群号|#群短码> +页码";

export async function handleRules(
  ctx: RulesContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  const args = parts.slice(2);
  switch (normalize(parts[1])) {
    case "set":
    case "设置": {
      const edit = parseRuleEdit(ctx, groupId, args);
      return edit
        ? setRule(ctx, userId, edit)
        : { ok: false, text: SET_GROUP_REQUIRED };
    }
    case "add":
    case "新增":
    case "加": {
      const edit = parseRuleEdit(ctx, groupId, args);
      return edit
        ? addRuleEntry(ctx, userId, edit)
        : { ok: false, text: ENTRY_GROUP_REQUIRED };
    }
    case "del":
    case "delete":
    case "删除": {
      const edit = parseRuleEdit(ctx, groupId, args);
      return edit
        ? deleteRuleEntry(ctx, userId, edit)
        : { ok: false, text: ENTRY_GROUP_REQUIRED };
    }
    case "panel":
    case "reset":
    case "恢复继承":
      return handlePanelCommand(ctx, groupId, userId, parts);
    case "overrides":
    case "覆盖":
      return ruleOverridesCard(ctx, userId, pageOf(args));
    case "keyword":
    case "keywords":
    case "关键词":
      return handleKeywordPage(ctx, groupId, userId, parts);
    case "list":
    case "列表":
      return overviewOrPicker(ctx, groupId, userId, parts, args);
    default:
      // 超管私信裸发 `/rules` 看的是全局规则，选群走卡片上的「选择群」（`/rules list`）
      return canManageGlobalRules(ctx, userId)
        ? rulesCard(ctx, groupId, userId, parts)
        : overviewOrPicker(ctx, groupId, userId, parts, parts.slice(1));
  }
}

/** 规则概览；私信里没写群号时先选群。 */
function overviewOrPicker(
  ctx: RulesContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
  args: readonly string[],
): CommandResult {
  const scope = resolveGroupScope(ctx.helpers, {
    groupId,
    userId,
    args,
    level: PermissionLevel.Moderator,
    title: "群规则",
    command: "/rules list",
    intro: () => "请选择要查看或修改规则的群：",
  });
  switch (scope.kind) {
    case "card":
      return scope.card;
    case "group":
      return rulesCard(ctx, scope.groupId, userId, []);
    case "none":
      return rulesCard(
        ctx,
        groupId,
        userId,
        normalize(parts[1]) === "list" || parts[1] === "列表"
          ? ["rules", ...args]
          : parts,
      );
  }
}

/**
 * `set / add / del` 的目标解析：
 *
 * - 全局：`all <字段> <值>`；
 * - 群内：`<字段> <值>`；
 * - 私信：`<群号|#群短码> <字段> <值>`，群解析不出来时返回 `undefined`。
 */
function parseRuleEdit(
  ctx: RulesContext,
  groupId: string | undefined,
  args: readonly string[],
): RuleEdit | undefined {
  const edit = (target: string, [field = "", ...value]: readonly string[]) => ({
    groupId: target,
    field,
    value: value.join(" "),
  });
  if (isGlobalTarget(args[0])) {
    return edit(DEFAULT_GROUP_ID, args.slice(1));
  }
  if (groupId) {
    return edit(groupId, args);
  }
  const target = ctx.helpers.resolveTargetGroupId(undefined, args[0]);
  return target ? edit(target, args.slice(1)) : undefined;
}

/** `/rules keyword [群] [+页码]`：打开关键词子卡的指定页。 */
function handleKeywordPage(
  ctx: RulesContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): CommandResult {
  const args = parts.slice(2);
  if (groupId) {
    return rulesPanelCard(ctx, "keyword", groupId, userId, undefined, pageOf(args));
  }
  // 私信里允许 `<群号|#群短码>` 前缀；页码（`+2`、`2`）不算群参数，群号至少 5 位
  const [target] = args;
  if (target === undefined || /^(?:\+\d+|\d{1,4})$/u.test(target)) {
    return rulesCard(ctx, groupId, userId, parts);
  }
  const targetGroupId = ctx.helpers.resolveTargetGroupId(undefined, target);
  if (!targetGroupId) {
    return { ok: false, text: KEYWORD_GROUP_REQUIRED };
  }
  return rulesPanelCard(
    ctx,
    "keyword",
    targetGroupId,
    userId,
    undefined,
    pageOf(args.slice(1)),
  );
}

/** `/rules panel <子卡> [deny] [+页码]` 打开子卡；`/rules reset <子卡|全部>` 恢复继承。 */
function handlePanelCommand(
  ctx: RulesContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): CommandResult {
  const isReset = normalize(parts[1]) !== "panel";
  const edit = parseRuleEdit(ctx, groupId, parts.slice(2));
  const name = edit?.field.toLowerCase() ?? "";
  if (edit && isReset && name === "全部" && edit.groupId !== DEFAULT_GROUP_ID) {
    return resetAllRulesCard(ctx, edit.groupId, userId, groupId);
  }
  if (!edit || !Object.hasOwn(RULE_PANEL_FIELDS, name)) {
    return { ok: false, text: RULES_PANEL_USAGE };
  }
  if (isReset) {
    return resetRulePageCard(ctx, edit.groupId, name, "all", userId, groupId);
  }
  const options = edit.value.split(" ");
  return rulesPanelCard(
    ctx,
    name,
    edit.groupId,
    userId,
    undefined,
    pageOf(options),
    options.includes("deny") ? "deny" : "allow",
  );
}

/** 取 `+<页码>`；`extractPageToken` 会跳过第一个元素（动作名），这里补一个占位。 */
function pageOf(args: readonly string[]): number {
  return extractPageToken(["", ...args]).page;
}
