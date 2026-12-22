import type { BotModule } from "../../bot/botModule.js";
import { joinCallbacks } from "./callbacks.js";
import type { JoinContext } from "./context.js";
import {
  handleApprove,
  handlePending,
  handleReject,
} from "./reviewCommands.js";
import { handleSync } from "./syncCommands.js";

/** 入群审核：申请状态机、规则评估、审批与官方对账。 */
export function createJoinModule(ctx: JoinContext): BotModule {
  return {
    name: "join",
    commands: [
      {
        names: ["pending", "待审批"],
        title: "待审批入群申请",
        health: "join",
        handle: ({ groupId, userId, parts }) =>
          handlePending(ctx, groupId, userId, parts),
      },
      {
        names: ["approve", "通过"],
        title: "审批结果",
        health: "join",
        handle: ({ groupId, userId, parts }) =>
          handleApprove(ctx, groupId, userId, parts),
      },
      {
        names: ["reject", "拒绝"],
        title: "审批结果",
        health: "join",
        handle: ({ groupId, userId, parts }) =>
          handleReject(ctx, groupId, userId, parts),
      },
      {
        names: ["sync", "同步"],
        title: "同步官方申请",
        health: "join",
        handle: ({ groupId, userId, parts }) =>
          handleSync(ctx, groupId, userId, parts),
      },
    ],
    callbacks: joinCallbacks(ctx),
  };
}
