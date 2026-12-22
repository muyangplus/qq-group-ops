import type { BotModule } from "../../bot/botModule.js";
import { actionButton, cardify, viewButton } from "../../bot/commandKit.js";
import type { PermissionsContext } from "./context.js";
import { handleMyPermission, handlePermissionConfig } from "./permCommands.js";

/** 权限：全局 / 本群角色的授予、撤销与查询。 */
export function createPermissionsModule(ctx: PermissionsContext): BotModule {
  return {
    name: "permissions",
    commands: [
      {
        names: ["myperm", "我的权限"],
        title: "我的权限",
        health: "permissions",
        handle: ({ groupId, userId }) =>
          ctx.helpers.privateOnly(
            groupId,
            userId,
            cardify("我的权限", handleMyPermission(ctx, groupId, userId), [
              [
                actionButton("profile", "我的资料", "/profile"),
                viewButton(
                  "activity",
                  "活动",
                  "activity",
                  "page",
                  groupId ?? "",
                  1,
                ),
                viewButton("help", "权限帮助", "help", "topic", "perm"),
              ],
            ]),
          ),
      },
      {
        names: ["perm", "权限"],
        title: "权限配置",
        health: "permissions",
        handle: ({ groupId, userId, parts }) =>
          cardify(
            "权限配置",
            handlePermissionConfig(ctx, groupId, userId, parts),
            [
              [
                viewButton("help", "权限帮助", "help", "topic", "perm"),
                viewButton("myperm", "我的权限", "cmd", "run", "/myperm"),
              ],
            ],
          ),
      },
    ],
  };
}
