import type { BotModule } from "../../bot/botModule.js";
import { settingsCallbacks } from "./callbacks.js";
import type { SettingsContext } from "./context.js";
import { handleConfig } from "./configCommands.js";

/** 平台热配置。 */
export function createSettingsModule(ctx: SettingsContext): BotModule {
  return {
    name: "settings",
    commands: [
      {
        names: ["config", "配置"],
        handle: ({ groupId, userId, parts }) =>
          handleConfig(ctx, groupId, userId, parts),
      },
    ],
    callbacks: settingsCallbacks(ctx),
  };
}
