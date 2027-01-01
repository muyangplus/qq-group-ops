import type { CallbackDefinition } from "../../bot/botModule.js";
import { withPage } from "../../bot/manualCommands.js";
import { blacklistCard, blacklistTarget } from "./blacklistCard.js";
import { blacklistDeleteCard } from "./blacklistCommands.js";
import type { BlacklistContext } from "./context.js";

/**
 * 按钮回调（`cb:<namespace>:<action>[:args]`）。
 *
 * 每个被调用的卡片函数都会**重新做权限校验**，不能信按钮（见 docs/CARD-STANDARD.md §5）。
 */
export const blacklistCallbacks = (
  ctx: BlacklistContext,
): CallbackDefinition[] => [
  {
    namespace: "blacklist",
    health: "blacklist",
    manualCommand: (action, [scope, target, third], groupId) => {
      const isGlobal = scope === "global";
      // 本群名单只能在群里改
      if (!isGlobal && (groupId === undefined || target !== groupId)) {
        return undefined;
      }
      const suffix = isGlobal ? " 全局" : "";
      if (action === "del") {
        return third && `/blacklist del ${ctx.helpers.displayUser(third)}${suffix}`;
      }
      return withPage(`/blacklist list${suffix}`, third);
    },
    render: async ({ action, args, userId, groupId }) => {
      if (action === "del") {
        const [scope, targetGroupId, targetUserId, page] = args;
        if (!scope || !targetUserId) {
          return undefined;
        }
        const card = await blacklistDeleteCard(ctx, {
          target: blacklistTarget(scope === "global", targetGroupId),
          targetUserId,
          page: parsePage(page),
          viewerId: userId,
          replyGroupId: groupId,
        });
        return card.rich;
      }
      const [scope, targetGroupId, page] = args;
      return blacklistCard(
        ctx,
        blacklistTarget(scope === "global", targetGroupId ?? groupId),
        parsePage(page),
        userId,
      ).rich;
    },
  },
];

function parsePage(raw: string | undefined): number {
  return Number.parseInt(raw ?? "1", 10) || 1;
}
