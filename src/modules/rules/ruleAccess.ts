import { type CardButton, renderCard } from "../../bot/cardTemplate.js";
import { type CardResult, viewButton } from "../../bot/commandKit.js";
import { PermissionLevel, PlatformLevel } from "../../kernel/enums.js";
import type { RulesContext } from "./context.js";
import { DEFAULT_GROUP_ID } from "./groupConfigCore.js";
import { ruleBackButton } from "./ruleButtons.js";
import { GLOBAL_RULES_DENIED } from "./ruleUsage.js";

/** 群规则的权限判定与拒绝卡：指令、子卡、回调都只从这里取判据。 */

/** 全局默认规则只有平台超管能看能改。 */
export function canManageGlobalRules(
  ctx: RulesContext,
  userId: string,
): boolean {
  return ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin);
}

/**
 * 规则目标的「可管理」判据（H8-5）。
 *
 * 目标可能是**全局默认规则**（`__default__`，`/rules all`）：那只有平台超管能改；
 * 普通群的门槛是群管理员 130（H2 不收紧到本群超管 140）。
 */
export function canManageRules(
  ctx: RulesContext,
  userId: string,
  targetGroupId: string,
): boolean {
  return targetGroupId === DEFAULT_GROUP_ID
    ? canManageGlobalRules(ctx, userId)
    : ctx.permissions.meetsInGroup(
        userId,
        targetGroupId,
        PermissionLevel.GroupAdmin,
      );
}

/** 审核员及以上可以查看本群规则。 */
export function canViewRules(
  ctx: RulesContext,
  userId: string,
  targetGroupId: string,
): boolean {
  return ctx.permissions.meetsInGroup(
    userId,
    targetGroupId,
    PermissionLevel.Moderator,
  );
}

/** 没有执行的统一提示卡：`ok: false` + 一个出口按钮。 */
export function refusalCard(
  title: string,
  lines: readonly string[],
  exit: CardButton = viewButton("help", "指令帮助", "help", "home"),
): CardResult {
  const rich = renderCard({ title, lines, rows: [[exit]] });
  return { ok: false, text: rich.text, rich };
}

/** 权限不足 / 目标非法时的统一子卡提示（可返回规则概览）。 */
export function ruleDeniedCard(
  targetGroupId: string,
  reason: string,
): CardResult {
  return refusalCard("权限不足", [reason], ruleBackButton(targetGroupId));
}

export function globalRulesDeniedCard(): CardResult {
  return refusalCard("权限不足", [GLOBAL_RULES_DENIED]);
}

/** 子卡与回调的前置检查：不可管理时返回拒绝卡，`action` 说明缺权限的是什么动作。 */
export function denyUnlessManager(
  ctx: RulesContext,
  userId: string,
  targetGroupId: string,
  action: string,
): CardResult | undefined {
  return canManageRules(ctx, userId, targetGroupId)
    ? undefined
    : ruleDeniedCard(targetGroupId, `${action}需要群管理员或以上权限。`);
}
