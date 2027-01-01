import type { CallbackDefinition } from "../../bot/botModule.js";
import type { CardResult } from "../../bot/commandKit.js";
import { ruleManualCommand } from "./ruleManualCommands.js";
import type { RulesContext } from "./context.js";
import { DEFAULT_GROUP_ID } from "./groupConfigCore.js";
import {
  clearKeywordsCard,
  clearRuleListCard,
  delKeywordCard,
  keywordListCard,
  punishToggleCard,
  regexListCard,
  resetAllRulesCard,
  resetRulePageCard,
  rosterToggleCard,
  toggleRulesCard,
} from "./ruleActions.js";
import type { RosterMode } from "./ruleFields.js";
import { ruleOverridesCard, rulesCard } from "./ruleOverviewCards.js";
import { rulesPanelCard } from "./rulePanels.js";

/** 点按钮的人与所在群（私信时 `groupId` 为空）。 */
interface Actor {
  readonly userId: string;
  readonly groupId: string | undefined;
}

type ActionHandler = (
  ctx: RulesContext,
  args: readonly string[],
  actor: Actor,
) => CardResult | Promise<CardResult> | undefined;

const pageOf = (raw: string | undefined): number =>
  Number.parseInt(raw ?? "1", 10) || 1;

const modeOf = (raw: string | undefined): RosterMode =>
  raw === "deny" ? "deny" : "allow";

const openPanel: ActionHandler = (ctx, args, { userId }) => {
  const [target, panel, page, mode] = args;
  return target && panel
    ? rulesPanelCard(
        ctx,
        panel,
        target,
        userId,
        undefined,
        pageOf(page),
        modeOf(mode),
      )
    : undefined;
};

/** 动作 → 处理函数；必填参数缺失时返回 `undefined`（不产生消息）。 */
const ACTIONS: ReadonlyMap<string, ActionHandler> = new Map<
  string,
  ActionHandler
>([
  ["panel", openPanel],
  ["panelPage", openPanel],
  ["all", (ctx, _args, { userId, groupId }) =>
    rulesCard(ctx, groupId, userId, ["rules", "all"])],
  ["overrides", (ctx, [page], { userId }) =>
    ruleOverridesCard(ctx, userId, pageOf(page))],
  ["keywords", (ctx, [target, page], { userId, groupId }) =>
    target
      ? keywordListCard(ctx, target, userId, pageOf(page), groupId)
      : undefined],
  ["regexes", (ctx, [target], { userId, groupId }) =>
    target ? regexListCard(ctx, target, userId, groupId) : undefined],
  ["toggle", (ctx, args, { userId, groupId }) => {
    const [target, field, value, panel, page, mode] = args;
    return target && field && value
      ? toggleRulesCard(
          ctx,
          target,
          field,
          value,
          userId,
          panel,
          groupId,
          pageOf(page),
          modeOf(mode),
        )
      : undefined;
  }],
  ["punishToggle", (ctx, [target, key], { userId, groupId }) =>
    target && key
      ? punishToggleCard(ctx, target, key, userId, groupId)
      : undefined],
  ["rosterToggle", (ctx, args, { userId, groupId }) => {
    const [target, field, mode, option, page] = args;
    return target && field && option
      ? rosterToggleCard(
          ctx,
          target,
          field,
          modeOf(mode),
          option,
          userId,
          groupId,
          pageOf(page),
        )
      : undefined;
  }],
  ["delKeyword", (ctx, [target, serial, page], { userId, groupId }) =>
    target
      ? delKeywordCard(
          ctx,
          target,
          Number(serial || Number.NaN),
          pageOf(page),
          userId,
          groupId,
        )
      : undefined],
  ["clearKeyword", (ctx, [target], { userId, groupId }) =>
    target ? clearKeywordsCard(ctx, target, userId, groupId) : undefined],
  ["clearList", (ctx, [target, field], { userId, groupId }) =>
    target && field
      ? clearRuleListCard(ctx, target, field, userId, groupId)
      : undefined],
  ["resetPage", (ctx, args, { userId, groupId }) => {
    const [target, panel, fields, page, mode] = args;
    return target && panel && fields
      ? resetRulePageCard(
          ctx,
          target,
          panel,
          fields,
          userId,
          groupId,
          pageOf(page),
          modeOf(mode),
        )
      : undefined;
  }],
  ["resetAll", (ctx, [target], { userId, groupId }) =>
    target ? resetAllRulesCard(ctx, target, userId, groupId) : undefined],
]);

/** 其余动作（`view` 与旧按钮）都打开规则概览。 */
const openOverview: ActionHandler = (ctx, args, { userId, groupId }) =>
  args[0] === DEFAULT_GROUP_ID
    ? rulesCard(ctx, groupId, userId, ["rules", "all"])
    : // 按钮带的是内部群 id：直接当目标用，没绑过群号的群反查不出来
      rulesCard(ctx, groupId ?? args[0], userId, ["rules", ...args]);

/**
 * 按钮回调（`cb:rules:<action>[:args]`）。
 *
 * 每个被调用的卡片函数都会**重新做权限校验**，不能信按钮（见 docs/CARD-STANDARD.md §5）。
 */
export const rulesCallbacks = (ctx: RulesContext): CallbackDefinition[] => [
  {
    namespace: "rules",
    health: "config",
    manualCommand: (action, args, groupId) =>
      ruleManualCommand(ctx, action, args, groupId),
    render: async ({ action, args, userId, groupId }) => {
      const handler = ACTIONS.get(action) ?? openOverview;
      return (await handler(ctx, args, { userId, groupId }))?.rich;
    },
  },
];
