import type { BotModule } from "../../bot/botModule.js";
import type { PrivacyContext } from "./context.js";
import { handleData } from "./dataCommands.js";

/** 个人数据导出 / 匿名化与保留期清理。 */
export function createPrivacyModule(ctx: PrivacyContext): BotModule {
  return {
    name: "privacy",
    commands: [
      {
        names: ["data", "隐私"],
        handle: ({ groupId, userId, parts }) =>
          handleData(ctx, groupId, userId, parts),
      },
    ],
  };
}
