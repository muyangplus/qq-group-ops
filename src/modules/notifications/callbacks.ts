import type { CallbackDefinition } from "../../bot/botModule.js";
import { pageArg } from "../../bot/callbackData.js";
import { withPage } from "../../bot/manualCommands.js";
import type { NotificationsContext } from "./context.js";
import { notifyCard } from "./notifyCards.js";
import {
  notifyTestCard,
  notifyToggleCard,
  notifyUnsubscribeCard,
} from "./notifyCommands.js";
import { notifyLevelPanel, notifyResetLevelsCard } from "./notifyLevelCards.js";
import { isNotifyChannel, NOTIFY_SCOPE_ALL } from "./notifyTopics.js";

/**
 * 按钮回调（`cb:<namespace>:<action>[:args]`）。
 *
 * 每个被调用的卡片函数都会**重新做权限校验**，不能信按钮（见 docs/CARD-STANDARD.md §5）。
 */
export const notificationsCallbacks = (
  ctx: NotificationsContext,
): CallbackDefinition[] => [
  {
    namespace: "notify",
    health: "notify",
    manualCommand: (action, args, groupId) => {
      switch (action) {
        case "view":
          return withPage("/notify", args[0]);
        case "test":
          return `/notify test ${args[0]}`;
        case "set": {
          const [topic, scope, value] = args;
          if (scope !== NOTIFY_SCOPE_ALL && scope !== groupId) {
            return undefined;
          }
          return `/notify ${value} ${topic}${scope === NOTIFY_SCOPE_ALL ? " 全部" : ""}`;
        }
        default:
          return undefined;
      }
    },
    render: async ({ action, args, userId, groupId }) => {
      // 统一订阅菜单：`cb:notify:set:<频道>:<范围>:<on|off>` / `test:<频道>` / `view`
      if (action === "set") {
        const [channel, scope, value] = args;
        if (!channel || !scope || (value !== "on" && value !== "off")) {
          return undefined;
        }
        const card = notifyToggleCard(
          ctx,
          channel,
          scope,
          value === "on",
          userId,
          groupId,
        );
        return card.rich;
      }
      if (action === "test") {
        const channel = args[0];
        if (!channel || !isNotifyChannel(channel)) {
          return undefined;
        }
        const card = await notifyTestCard(
          ctx,
          channel,
          userId,
          groupId,
          groupId,
        );
        return card.rich;
      }
      // 推送卡底部的「取消订阅此通知」：`cb:notify:unsub:<话题>:<范围>`
      if (action === "unsub") {
        const [topic, scope] = args;
        if (!topic || !scope) {
          return undefined;
        }
        return notifyUnsubscribeCard(ctx, topic, scope, userId, groupId).rich;
      }
      // 话题门槛子卡（仅全局超管）：查看 / 翻页 / 恢复默认
      if (action === "level") {
        return notifyLevelPanel(ctx, userId, undefined, pageArg(args) ?? 1)
          .rich;
      }
      if (action === "levelReset") {
        return notifyResetLevelsCard(ctx, userId, groupId).rich;
      }
      // 其余动作（`view` / 未知）都回到通知中心；`view` 可带页码
      const page = action === "view" ? pageArg(args) : undefined;
      return notifyCard(ctx, groupId, userId, undefined, page).rich;
    },
  },
];
