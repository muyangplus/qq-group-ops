import type { BotModule } from "../../bot/botModule.js";
import { pollCallbacks } from "./callbacks.js";
import type { PollsContext } from "./context.js";
import { handleVote } from "./pollCommands.js";

/** 群投票。 */
export function createPollsModule(ctx: PollsContext): BotModule {
  return {
    name: "polls",
    commands: [
      {
        names: ["vote", "投票"],
        title: "群投票",
        health: "poll",
        handle: ({ groupId, userId, parts }) =>
          handleVote(ctx, groupId, userId, parts),
      },
    ],
    callbacks: pollCallbacks(ctx),
  };
}
