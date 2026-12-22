import type { BotModule } from "../../bot/botModule.js";
import { notificationsCallbacks } from "./callbacks.js";
import type { NotificationsContext } from "./context.js";
import { handleNotify } from "./notifyCommands.js";

/** 通知中心：话题订阅、门槛与私信投递。 */
export function createNotificationsModule(
  ctx: NotificationsContext,
): BotModule {
  return {
    name: "notifications",
    commands: [
      {
        names: ["notify", "push", "推送", "订阅"],
        title: "入群申请推送",
        health: "notify",
        handle: ({ groupId, userId, parts }) =>
          handleNotify(ctx, groupId, userId, parts),
      },
    ],
    callbacks: notificationsCallbacks(ctx),
  };
}
