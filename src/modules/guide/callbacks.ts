import type { CallbackDefinition } from "../../bot/botModule.js";
import type { GuideContext } from "./context.js";
import { helpCard } from "./helpCommands.js";
import { menuMessage } from "./menuCommands.js";
import { testCard } from "./testCommands.js";
import { welcomeCallbacks } from "./welcomeButtons.js";

/**
 * 按钮回调（`cb:<namespace>:<action>[:args]`）。
 *
 * 每个被调用的卡片函数都会**重新做权限校验**，不能信按钮（见 docs/CARD-STANDARD.md §5）。
 */
export const guideCallbacks = (ctx: GuideContext): CallbackDefinition[] => [
  welcomeCallbacks(ctx),
  {
    namespace: "menu",
    manualCommand: (_action, [section]) =>
      section === undefined || section === "main" ? "/menu" : `/menu ${section}`,
    render: async ({ args, userId, groupId }) => {
      // 活动层级直接用活动列表卡（带分页与操作按钮），其余层级走菜单定义
      if (args[0] === "activity" && groupId) {
        return ctx.activityMenu(groupId, userId);
      }
      return menuMessage(ctx, args[0], groupId, userId);
    },
  },
  {
    namespace: "help",
    manualCommand: (action, [topic]) =>
      action === "topic" && topic
        ? `/help ${topic}`
        : action === "list"
          ? "/help all"
          : "/help",
    render: async ({ action, args, userId, groupId }) => {
      const topic =
        action === "topic" ? args[0] : action === "list" ? "all" : undefined;
      return helpCard(ctx, groupId, userId, topic).rich;
    },
  },
  {
    namespace: "testmenu",
    render: async ({ parsed, event }) => ctx.testMenu?.render(parsed, event),
  },
  {
    namespace: "test",
    render: async ({ userId, groupId }) => {
      return testCard(ctx, groupId, userId).rich;
    },
  },
];
