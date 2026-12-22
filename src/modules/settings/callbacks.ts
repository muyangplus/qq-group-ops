import type { CallbackDefinition } from "../../bot/botModule.js";
import { pageArg } from "../../bot/callbackData.js";
import type { SettingsContext } from "./context.js";
import { configPanelCard } from "./configCommands.js";

/**
 * 按钮回调（`cb:<namespace>:<action>[:args]`）。
 *
 * 每个被调用的卡片函数都会**重新做权限校验**，不能信按钮（见 docs/CARD-STANDARD.md §5）。
 */
export const settingsCallbacks = (
  ctx: SettingsContext,
): CallbackDefinition[] => [
  {
    namespace: "config",
    render: async ({ args, userId }) => {
      return configPanelCard(ctx, userId, pageArg(args) ?? 1).rich;
    },
  },
];
