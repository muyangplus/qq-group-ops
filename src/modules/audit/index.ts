import type { BotModule } from "../../bot/botModule.js";
import { auditCallbacks } from "./callbacks.js";
import type { AuditContext } from "./context.js";
import { handleAudit } from "./auditCommands.js";
import { handleExport } from "./exportCommands.js";

/** 审计日志：写入、查询与脱敏导出。 */
export function createAuditModule(ctx: AuditContext): BotModule {
  return {
    name: "audit",
    commands: [
      {
        names: ["audit", "日志"],
        title: "审计记录",
        health: "audit",
        handle: ({ groupId, userId, parts }) =>
          handleAudit(ctx, groupId, userId, parts),
      },
      {
        names: ["export", "导出"],
        health: "audit",
        handle: ({ groupId, userId, parts }) =>
          handleExport(ctx, groupId, userId, parts),
      },
    ],
    callbacks: auditCallbacks(ctx),
  };
}
