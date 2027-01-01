import type { BotModule } from "../../bot/botModule.js";
import { opsCallbacks } from "./callbacks.js";
import type { OpsContext } from "./context.js";
import { deployRollbackCard } from "./deployCommands.js";
import {
  migrateCard,
  migrateRefreshCard,
  migrateRunCard,
} from "./migrateCommands.js";
import {
  restartCard,
  restartCheckCard,
  restartNowCard,
} from "./restartCommands.js";
import { handleStatus } from "./statusCommands.js";
import { stopCard, stopGoCard, stopResumeCard, stopSilenceCard } from "./stopCommands.js";

/** 运维：状态、重启、停机、部署与数据迁移。
 *
 * 全部是诊断与恢复入口，所以**都不挂功能闸门**。 */
export function createOpsModule(ctx: OpsContext): BotModule {
  return {
    name: "ops",
    commands: [
      {
        names: ["status", "状态"],
        title: "运行状态",
        handle: ({ groupId, userId, parts }) =>
          handleStatus(ctx, groupId, userId, parts),
      },
      {
        names: ["restart", "重启"],
        handle: ({ groupId, userId, parts }) => {
          switch ((parts[1] ?? "").trim().toLowerCase()) {
            case "now":
              return restartNowCard(ctx, userId, groupId);
            case "force":
              return restartNowCard(ctx, userId, groupId, { force: true });
            case "check":
              return restartCheckCard(ctx, userId);
            case "rollback":
              return deployRollbackCard(ctx, userId);
            default:
              return restartCard(ctx, userId);
          }
        },
      },
      {
        names: ["stop", "停机", "停用"],
        handle: ({ groupId, userId, parts }) => {
          // 停机 / 静默是运维动作，不在群里广播。`parts[0]` 是指令本身，时长从 `parts[1]` 起。
          const arg = parts[1]?.trim() ?? "";
          return ctx.helpers.privateOnly(
            groupId,
            userId,
            arg.toLowerCase() === "now"
              ? stopGoCard(ctx, userId)
              : arg.length > 0
                ? stopSilenceCard(ctx, userId, arg)
                : stopCard(ctx, userId),
          );
        },
      },
      {
        names: ["start", "恢复", "启动"],
        handle: ({ groupId, userId }) =>
          ctx.helpers.privateOnly(groupId, userId, stopResumeCard(ctx, userId)),
      },
      {
        names: ["migrate", "迁移"],
        handle: ({ groupId, userId, parts }) => {
          const sub = (parts[1] ?? "").trim().toLowerCase();
          // 文本兜底：卡片按钮没渲染出来时，手输也能走同一条路
          if (["run", "confirm", "开始", "确定"].includes(sub)) {
            return migrateRunCard(ctx, userId, groupId);
          }
          if (["check", "preview", "检查", "预览"].includes(sub)) {
            return migrateRefreshCard(ctx, userId, groupId);
          }
          return migrateCard(ctx, userId, groupId);
        },
      },
    ],
    callbacks: opsCallbacks(ctx),
  };
}
