import type { CallbackDefinition } from "../../bot/botModule.js";
import type { RulesContext } from "./context.js";
import {
  clearKeywordsCard,
  clearRuleListCard,
  delKeywordCard,
  keywordListCard,
  punishToggleCard,
  resetAllRulesCard,
  resetRulePageCard,
  rosterToggleCard,
  ruleOverridesCard,
  rulesCard,
  rulesPanelCard,
  toggleRulesCard,
} from "./ruleCommands.js";

/**
 * 按钮回调（`cb:<namespace>:<action>[:args]`）。
 *
 * 每个被调用的卡片函数都会**重新做权限校验**，不能信按钮（见 docs/CARD-STANDARD.md §5）。
 */
export const rulesCallbacks = (ctx: RulesContext): CallbackDefinition[] => [
  {
    namespace: "rules",
    health: "config",
    render: async ({ action, args, userId, groupId }) => {
      // 所有规则回调都在这里重新做权限校验（见 docs/CARD-STANDARD.md §5）：
      // `toggle` / `resetPage` / `resetAll` / `delKeyword` / `clearKeyword` / `rosterToggle`
      // 需要群管理员（或超管），`panel` / `all` / `overrides` 至少需要审核员（查看）；
      // 具体校验在对应方法内部完成，越权返回「权限不足」卡片。
      if (action === "toggle") {
        const [targetGroupId, field, value, panel, page, mode] = args;
        if (!targetGroupId || !field || !value) {
          return undefined;
        }
        const card = await toggleRulesCard(
          ctx,
          targetGroupId,
          field,
          value,
          userId,
          panel,
          groupId,
          Number.parseInt(page ?? "1", 10) || 1,
          mode === "deny" ? "deny" : "allow",
        );
        return card.rich;
      }
      if (action === "punishToggle") {
        const [targetGroupId, key] = args;
        if (!targetGroupId || !key) {
          return undefined;
        }
        return punishToggleCard(ctx, targetGroupId, key, userId, groupId).rich;
      }
      if (action === "keywords") {
        // 词表走私信：群内明文列出违规词会被平台判「消息内容违规」
        const [targetGroupId, page] = args;
        if (!targetGroupId) {
          return undefined;
        }
        const card = await keywordListCard(
          ctx,
          targetGroupId,
          userId,
          Number.parseInt(page ?? "1", 10) || 1,
          groupId,
        );
        return card.rich;
      }
      if (action === "panel") {
        const [targetGroupId, panel, page, mode] = args;
        if (!targetGroupId || !panel) {
          return undefined;
        }
        return rulesPanelCard(
          ctx,
          panel,
          targetGroupId,
          userId,
          undefined,
          Number.parseInt(page ?? "1", 10) || 1,
          mode === "deny" ? "deny" : "allow",
        ).rich;
      }
      if (action === "panelPage") {
        const [targetGroupId, panel, page, mode] = args;
        if (!targetGroupId || !panel) {
          return undefined;
        }
        return rulesPanelCard(
          ctx,
          panel,
          targetGroupId,
          userId,
          undefined,
          Number.parseInt(page ?? "1", 10) || 1,
          mode === "deny" ? "deny" : "allow",
        ).rich;
      }
      if (action === "delKeyword") {
        const [targetGroupId, serial, page] = args;
        if (!targetGroupId) {
          return undefined;
        }
        return delKeywordCard(
          ctx,
          targetGroupId,
          Number.parseInt(serial ?? "0", 10),
          Number.parseInt(page ?? "1", 10) || 1,
          userId,
          groupId,
        ).rich;
      }
      if (action === "clearList") {
        const [targetGroupId, field] = args;
        if (!targetGroupId || !field) {
          return undefined;
        }
        return clearRuleListCard(ctx, targetGroupId, field, userId, groupId)
          .rich;
      }
      if (action === "clearKeyword") {
        const [targetGroupId] = args;
        if (!targetGroupId) {
          return undefined;
        }
        return clearKeywordsCard(ctx, targetGroupId, userId, groupId).rich;
      }
      if (action === "resetPage") {
        const [targetGroupId, panel, fields, page, mode] = args;
        if (!targetGroupId || !panel || !fields) {
          return undefined;
        }
        return resetRulePageCard(
          ctx,
          targetGroupId,
          panel,
          fields,
          userId,
          groupId,
          Number.parseInt(page ?? "1", 10) || 1,
          mode === "deny" ? "deny" : "allow",
        ).rich;
      }
      if (action === "resetAll") {
        const [targetGroupId] = args;
        if (!targetGroupId) {
          return undefined;
        }
        return resetAllRulesCard(ctx, targetGroupId, userId, groupId).rich;
      }
      if (action === "rosterToggle") {
        const [targetGroupId, field, mode, option, page] = args;
        if (!targetGroupId || !field || !option) {
          return undefined;
        }
        return rosterToggleCard(
          ctx,
          targetGroupId,
          field,
          mode === "deny" ? "deny" : "allow",
          option,
          userId,
          groupId,
          Number.parseInt(page ?? "1", 10) || 1,
        ).rich;
      }
      if (action === "overrides") {
        return ruleOverridesCard(
          ctx,
          userId,
          Number.parseInt(args[0] ?? "1", 10) || 1,
        ).rich;
      }
      const parts = action === "all" ? ["rules", "all"] : ["rules", ...args];
      return rulesCard(ctx, groupId, userId, parts).rich;
    },
  },
];
