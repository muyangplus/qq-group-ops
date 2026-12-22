import type { BotModule } from "../../bot/botModule.js";
import type { AnnouncementsContext } from "./context.js";
import { handleAnnounce } from "./announceCommands.js";

/** 定时发言。 */
export function createAnnouncementsModule(
  ctx: AnnouncementsContext,
): BotModule {
  return {
    name: "announcements",
    commands: [
      {
        names: ["announce", "定时发言"],
        title: "定时发言",
        health: "announce",
        handle: ({ groupId, userId, parts }) =>
          handleAnnounce(ctx, groupId, userId, parts),
      },
    ],
  };
}
