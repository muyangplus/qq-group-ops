import type { BotModule } from "../../bot/botModule.js";
import { cardifyAsync, viewButton } from "../../bot/commandKit.js";
import type { IdentityContext } from "./context.js";
import { handleBind } from "./bindCommands.js";

/** 账号绑定：OpenID 与 QQ 号 / 群号的映射、短码与展示名。 */
export function createIdentityModule(ctx: IdentityContext): BotModule {
  return {
    name: "identity",
    commands: [
      {
        names: ["bind", "绑定"],
        title: "绑定",
        health: "identity",
        binding: "none",
        handle: ({ groupId, userId, parts }) =>
          cardifyAsync("绑定", handleBind(ctx, groupId, userId, parts), [
            [
              viewButton("myperm", "我的权限", "cmd", "run", "/myperm"),
              viewButton("help", "绑定帮助", "help", "topic", "bind"),
            ],
          ]),
      },
    ],
  };
}
