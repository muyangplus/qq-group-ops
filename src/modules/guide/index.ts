import type { BotModule } from "../../bot/botModule.js";
import { guideCallbacks } from "./callbacks.js";
import type { GuideContext } from "./context.js";
import { handleHelp } from "./helpCommands.js";
import { handleMenu } from "./menuCommands.js";
import { handleTest, handleTestAt, handleTestMenu } from "./testCommands.js";

/** 帮助、菜单与自检入口。 */
export function createGuideModule(ctx: GuideContext): BotModule {
  return {
    name: "guide",
    commands: [
      {
        names: ["help", "帮助"],
        title: "指令帮助",
        binding: "none",
        handle: ({ groupId, userId, parts }) =>
          handleHelp(ctx, groupId, userId, parts),
      },
      {
        names: ["menu", "菜单"],
        title: "常用菜单",
        binding: "none",
        handle: ({ groupId, userId, parts }) =>
          handleMenu(ctx, groupId, userId, parts),
      },
      {
        names: ["test", "测试"],
        title: "自检结果",
        handle: ({ groupId, userId }) => handleTest(ctx, groupId, userId),
      },
      {
        names: ["testmenu"],
        title: "测试菜单",
        handle: ({ userId, parts }) => handleTestMenu(ctx, userId, parts),
      },
      {
        names: ["testat", "@测试"],
        handle: ({ groupId, userId, parts }) =>
          handleTestAt(ctx, groupId, userId, parts),
      },
    ],
    callbacks: guideCallbacks(ctx),
  };
}
