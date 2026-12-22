import type { CallbackDefinition } from "../../bot/botModule.js";
import type { BlacklistContext } from "./context.js";
import {
  blacklistDeleteCard,
  blacklistScopeCard,
} from "./blacklistCommands.js";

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
    render: async ({ action, args, userId, groupId }) => {
      if (action === "del") {
        const [scope, targetGroupId, targetUserId, page] = args;
        if (!scope || !targetUserId) {
          return undefined;
        }
        const card = await blacklistDeleteCard(ctx, {
          scope,
          groupId: targetGroupId ?? "",
          targetUserId,
          page: Number.parseInt(page ?? "1", 10) || 1,
          viewerId: userId,
          replyGroupId: groupId,
        });
        return card.rich;
      }
      const [scope, targetGroupId, page] = args;
      return blacklistScopeCard(ctx, {
        scope: scope ?? "group",
        groupId: targetGroupId ?? groupId ?? "",
        page: Number.parseInt(page ?? "1", 10) || 1,
        viewerId: userId,
      }).rich;
    },
  },
];
