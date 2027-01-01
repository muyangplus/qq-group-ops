import type { CallbackDefinition } from "../../bot/botModule.js";
import { pageArg, pageTargets } from "../../bot/callbackData.js";
import { withPage } from "../../bot/manualCommands.js";
import type { JoinContext } from "./context.js";
import { pendingCard } from "./pendingCard.js";
import { approveCard } from "./reviewCommands.js";
import { syncCard } from "./syncCommands.js";

/**
 * 按钮回调（`cb:<namespace>:<action>[:args]`）。
 *
 * 每个被调用的卡片函数都会**重新做权限校验**，不能信按钮（见 docs/CARD-STANDARD.md §5）。
 */
export const joinCallbacks = (ctx: JoinContext): CallbackDefinition[] => [
  {
    namespace: "pending",
    health: "join",
    manualCommand: (action, args, groupId) => {
      if (args[0] !== groupId) {
        return undefined;
      }
      return action === "approve"
        ? args[1] && `/approve ${ctx.helpers.displayRequest(args[1])}`
        : withPage("/pending", args[1]);
    },
    render: async ({ action, args, userId, groupId }) => {
      if (action === "approve") {
        const [targetGroupId, requestId, page] = args;
        if (!targetGroupId || !requestId) {
          return undefined;
        }
        const card = await approveCard(
          ctx,
          targetGroupId,
          requestId,
          userId,
          Number.parseInt(page ?? "1", 10) || 1,
          groupId,
        );
        return card.rich;
      }
      // 按钮带的是内部群 id：直接当目标用，没绑过群号的群反查不出来
      const [target] = pageTargets(args);
      return pendingCard(
        ctx,
        groupId ?? target,
        userId,
        ["pending", `+${pageArg(args) ?? 1}`],
      ).rich;
    },
  },
  {
    namespace: "sync",
    health: "join",
    manualCommand: (_action, [target = ""], groupId) =>
      target === "" || target === groupId ? "/sync" : undefined,
    render: async ({ args, userId, groupId }) => {
      const targetGroupId = args[0] ?? groupId;
      if (!targetGroupId) {
        return undefined;
      }
      const card = await syncCard(ctx, targetGroupId, userId, groupId);
      return card.rich;
    },
  },
];
