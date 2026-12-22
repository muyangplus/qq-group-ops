import type { BotModule } from "../../bot/botModule.js";
import { activityCallbacks } from "./callbacks.js";
import type { ActivityContext } from "./context.js";
import { handleActivity } from "./activityCommands.js";

/** 活动：发布、报名、候补、通知、统计与导出。 */
export function createActivityModule(ctx: ActivityContext): BotModule {
  return {
    name: "activity",
    commands: [
      {
        names: ["activity", "活动"],
        title: "活动",
        health: "activity",
        handle: ({ groupId, userId, parts }) =>
          handleActivity(ctx, groupId, userId, parts),
      },
    ],
    callbacks: activityCallbacks(ctx),
  };
}
