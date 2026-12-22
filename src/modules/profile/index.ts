import type { BotModule } from "../../bot/botModule.js";
import { actionButton, cardify, viewButton } from "../../bot/commandKit.js";
import type { ProfileContext } from "./context.js";
import { aliasCard } from "./aliasCommands.js";
import { handleProfile } from "./profileCommands.js";

/** 个人资料与班级别名。 */
export function createProfileModule(ctx: ProfileContext): BotModule {
  return {
    name: "profile",
    commands: [
      {
        names: ["profile", "资料"],
        title: "个人资料",
        health: "profile",
        binding: "user",
        handle: ({ groupId, userId, parts }) =>
          ctx.helpers.privateOnly(
            groupId,
            userId,
            cardify("个人资料", handleProfile(ctx, userId, parts), [
              [
                actionButton("set-name", "填姓名", "/profile set 姓名 "),
                actionButton("set-id", "填学号", "/profile set 学号 "),
                actionButton("set-class", "填班级", "/profile set 班级 "),
                actionButton("set-college", "填学院", "/profile set 学院 "),
              ],
              [
                viewButton(
                  "activity",
                  "活动",
                  "activity",
                  "page",
                  groupId ?? "",
                  1,
                ),
                viewButton("help", "帮助", "help", "topic", "profile"),
              ],
            ]),
          ),
      },
      {
        names: ["alias", "别名"],
        health: "alias",
        handle: ({ userId, parts }) =>
          cardify("班级别名表", aliasCard(ctx, userId, parts), [
            [
              viewButton("refresh", "刷新列表", "cmd", "run", "/alias"),
              viewButton("help", "查询帮助", "help", "topic", "alias"),
            ],
          ]),
      },
    ],
  };
}
