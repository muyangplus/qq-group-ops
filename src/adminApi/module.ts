import type { BotModule } from "../bot/botModule.js";
import type { AdminApiContext } from "./commandContext.js";
import { handleAdmin } from "./adminApiCommands.js";

/** 管理后台登录令牌签发。 */
export function createAdminApiModule(ctx: AdminApiContext): BotModule {
  return {
    name: "adminApi",
    commands: [
      {
        names: ["admin", "后台"],
        handle: ({ groupId, userId, parts }) =>
          handleAdmin(ctx, groupId, userId, parts),
      },
    ],
  };
}
