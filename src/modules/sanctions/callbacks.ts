import type { CallbackDefinition } from "../../bot/botModule.js";
import { withPage } from "../../bot/manualCommands.js";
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
    manualCommand: (action, [code = "", option], groupId) => {
      switch (action) {
        case "list":
          return code === groupId ? withPage("/punish list", option) : undefined;
        case "view":
          return `/punish #${code}`;
        case "release":
        case "kick":
          return `/punish ${action} #${code}`;
        // 后面由本人补秒数
        case "mute":
          return `/punish mute #${code} `;
        case "setmute":
          return `/punish mute #${code} ${option}`;
        case "blacklist":
          return `/punish blacklist #${code}${option === "global" ? " 全局" : ""}`;
        default:
          return undefined;
      }
    },
    render: async ({ action, args, userId, groupId }) => {
      const card = await punishCallbackCard(ctx, action, args, userId, groupId);
      return card?.rich;
    },
  },
  {
    namespace: "appeal",
    health: "sanction",
    render: async ({ action, args, userId }) => {
      const card = await appealCallbackCard(ctx, action, args, userId);
      return card?.rich;
    },
  },
];
