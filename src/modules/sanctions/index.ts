import type { BotModule } from "../../bot/botModule.js";
import { sanctionsCallbacks } from "./callbacks.js";
import type { SanctionsContext } from "./context.js";
import { handleAppeal } from "./appealCommands.js";
import { handlePunish } from "./punishCommands.js";

/** 处罚记录、卡片改处罚与申诉。 */
export function createSanctionsModule(ctx: SanctionsContext): BotModule {
  return {
    name: "sanctions",
    commands: [
      {
        names: ["punish", "处罚"],
        health: "sanction",
        handle: ({ groupId, userId, parts }) =>
          handlePunish(ctx, groupId, userId, parts),
      },
      {
        names: ["appeal", "申诉"],
        health: "sanction",
        binding: "none",
        handle: ({ groupId, userId, parts }) =>
          handleAppeal(ctx, groupId, userId, parts),
      },
    ],
    callbacks: sanctionsCallbacks(ctx),
  };
}
