import type { BotModule } from "../../bot/botModule.js";
import { rulesCallbacks } from "./callbacks.js";
import type { RulesContext } from "./context.js";
import { handleRules } from "./ruleCommands.js";

/** 群规则：全局默认 + 单群覆盖的配置。 */
export function createRulesModule(ctx: RulesContext): BotModule {
  return {
    name: "rules",
    commands: [
      {
        names: ["rules", "规则"],
        title: "群规则",
        health: "config",
        handle: ({ groupId, userId, parts }) =>
          handleRules(ctx, groupId, userId, parts),
      },
    ],
    callbacks: rulesCallbacks(ctx),
  };
}
