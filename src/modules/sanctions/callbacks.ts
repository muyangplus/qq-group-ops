import type { CallbackDefinition } from "../../bot/botModule.js";
import type { SanctionsContext } from "./context.js";
import { appealCallbackCard } from "./appealCommands.js";
import { punishCallbackCard } from "./punishCommands.js";

/**
 * 按钮回调（`cb:<namespace>:<action>[:args]`）。
 *
 * 每个被调用的卡片函数都会**重新做权限校验**，不能信按钮（见 docs/CARD-STANDARD.md §5）。
 */
export const sanctionsCallbacks = (
  ctx: SanctionsContext,
): CallbackDefinition[] => [
  {
    namespace: "punish",
    health: "sanction",
    render: async ({ action, args, userId, groupId }) => {
      const card = await punishCallbackCard(ctx, action, args, userId, groupId);
      return card?.rich;
    },
  },
  {
    namespace: "appeal",
    health: "sanction",
    render: async ({ action, args, userId, groupId }) => {
      const card = await appealCallbackCard(ctx, action, args, userId, groupId);
      return card?.rich;
    },
  },
];
