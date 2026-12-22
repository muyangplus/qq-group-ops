import type { CallbackDefinition } from "../../bot/botModule.js";
import type { ActivityContext } from "./context.js";
import { activityCallbackCard } from "./activityCommands.js";

/**
 * 按钮回调（`cb:<namespace>:<action>[:args]`）。
 *
 * 每个被调用的卡片函数都会**重新做权限校验**，不能信按钮（见 docs/CARD-STANDARD.md §5）。
 */
export const activityCallbacks = (
  ctx: ActivityContext,
): CallbackDefinition[] => [
  {
    namespace: "activity",
    health: "activity",
    render: async ({ action, args, userId, groupId }) => {
      // 活动回调：join / quit / info / signups / page / config / preview / open /
      // cancel / release / resend / status / set / bind / unbind / college / year /
      // subscribe / stats / export 全部由 AdminCommandService 内部再做一次权限校验。
      //
      // §B4：群内报名 / 取消报名是**静默**的（结果只私信），此时返回 undefined 表示
      // 「这个回调不产生群消息」；renderer 返回 undefined 时 CallbackRouter 只回包。
      const card = await activityCallbackCard(
        ctx,
        action,
        args,
        userId,
        groupId,
      );
      return card?.rich;
    },
  },
];
