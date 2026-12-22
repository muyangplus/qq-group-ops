import type { BotModule } from "../../bot/botModule.js";
import { blacklistCallbacks } from "./callbacks.js";
import type { BlacklistContext } from "./context.js";
import { handleBlacklist } from "./blacklistCommands.js";

/** 黑名单（本群 / 全局）。 */
export function createBlacklistModule(ctx: BlacklistContext): BotModule {
  return {
    name: "blacklist",
    commands: [
      {
        names: ["blacklist", "black", "黑名单"],
        health: "blacklist",
        handle: ({ groupId, userId, parts }) =>
          handleBlacklist(ctx, groupId, userId, parts),
      },
    ],
    callbacks: blacklistCallbacks(ctx),
  };
}
