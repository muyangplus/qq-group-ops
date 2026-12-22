import type { BotModule } from "../../bot/botModule.js";
import type { LookupContext } from "./context.js";
import { whoisCard } from "./whoisCommands.js";

/** 映射查询：跨模块只读汇总一个人 / 一个群的信息。 */
export function createLookupModule(ctx: LookupContext): BotModule {
  return {
    name: "lookup",
    commands: [
      {
        names: ["whois", "查询"],
        title: "映射查询",
        health: "identity",
        handle: ({ groupId, userId, parts }) =>
          whoisCard(ctx, groupId, userId, parts),
      },
    ],
  };
}
