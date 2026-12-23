import type { BotModule } from "../../bot/botModule.js";
import { formCallbacks } from "./callbacks.js";
import type { FormsContext } from "./context.js";
import { handleForm } from "./formCommands.js";

/** 信息收集表。 */
export function createFormsModule(ctx: FormsContext): BotModule {
  return {
    name: "forms",
    commands: [
      {
        names: ["form", "收集表", "填表"],
        title: "收集表",
        health: "form",
        // 填表的人不一定绑过 QQ 号；管理动作按权限判断
        binding: "none",
        handle: ({ groupId, userId, parts }) =>
          handleForm(ctx, groupId, userId, parts),
      },
    ],
    callbacks: formCallbacks(ctx),
  };
}
