import type {
  BotModule,
  CommandDefinition,
} from "../../bot/botModule.js";
import { feedbackCallbacks } from "./callbacks.js";
import type { FeedbackContext } from "./context.js";
import type { FeedbackKind } from "./feedback.js";
import { handleFeedback } from "./feedbackCommands.js";

/** 举报和意见箱。 */
export function createFeedbackModule(ctx: FeedbackContext): BotModule {
  const command = (
    names: CommandDefinition["names"],
    kind: FeedbackKind,
  ): CommandDefinition => ({
    names,
    title: "举报和意见",
    health: "feedback",
    // 提交的人不一定绑过 QQ 号；开关按权限判断
    binding: "none",
    handle: ({ groupId, userId, parts }) =>
      handleFeedback(ctx, { kind, groupId, userId, args: parts.slice(1) }),
  });
  return {
    name: "feedback",
    commands: [
      command(["report", "举报"], "report"),
      command(["feedback", "意见"], "suggestion"),
    ],
    callbacks: feedbackCallbacks(ctx),
  };
}
