import type { CallbackDefinition } from "../../bot/botModule.js";
import type { OpsContext } from "./context.js";
import {
  deployCancelCard,
  deployRestartNowCard,
  deployRollbackCard,
} from "./deployCommands.js";
import { moduleRetryCard } from "./healthCommands.js";
import { migrateRefreshCard, migrateRunCard } from "./migrateCommands.js";
import {
  restartCheckCard,
  restartNowCard,
  startupCheckCard,
} from "./restartCommands.js";
import { processCard, statusCard } from "./statusCommands.js";
import {
  stopGoCard,
  stopResumeCard,
  stopSilenceCallbackCard,
} from "./stopCommands.js";

/**
 * 按钮回调（`cb:<namespace>:<action>[:args]`）。
 *
 * 每个被调用的卡片函数都会**重新做权限校验**，不能信按钮（见 docs/CARD-STANDARD.md §5）。
 */
export const opsCallbacks = (ctx: OpsContext): CallbackDefinition[] => [
  {
    namespace: "deploy",
    manualCommand: (action) =>
      action === "rollback" ? "/restart rollback" : undefined,
    render: async ({ action, userId, groupId }) => {
      if (action === "cancel") {
        return deployCancelCard(ctx, userId).rich;
      }
      if (action === "now") {
        return deployRestartNowCard(ctx, userId, groupId).rich;
      }
      if (action === "rollback") {
        return (await deployRollbackCard(ctx, userId)).rich;
      }
      return undefined;
    },
  },
  {
    namespace: "restart",
    manualCommand: (action) => {
      const verb = { go: "now", force: "force", again: "check" }[action];
      return verb && `/restart ${verb}`;
    },
    render: async ({ action, userId, groupId }) => {
      if (action === "go") {
        return restartNowCard(ctx, userId, groupId).rich;
      }
      // 自检失败卡上的两个出口：跳过自检 / 只再检查一次
      if (action === "force") {
        return restartNowCard(ctx, userId, groupId, { force: true }).rich;
      }
      if (action === "again") {
        return restartCheckCard(ctx, userId).rich;
      }
      // 失败卡上的「自检结果」：把 data/startup-check.json 原文发过来
      if (action === "detail") {
        return startupCheckCard(ctx, userId).rich;
      }
      return undefined;
    },
  },
  {
    namespace: "stop",
    manualCommand: (action) => (action === "go" ? "/stop now" : undefined),
    render: async ({ action, args, userId }) => {
      // 停机 / 静默（ADR-0070）：`cb:stop:go` / `cb:stop:silence:<spec>` / `cb:stop:resume`
      if (action === "go") {
        return stopGoCard(ctx, userId).rich;
      }
      if (action === "silence") {
        return stopSilenceCallbackCard(ctx, userId, args[0]).rich;
      }
      if (action === "resume") {
        return stopResumeCard(ctx, userId).rich;
      }
      return undefined;
    },
  },
  {
    namespace: "migrate",
    manualCommand: (action) =>
      action === "run" ? "/migrate run" : "/migrate check",
    render: async ({ action, userId, groupId }) => {
      if (action === "run") {
        const card = await migrateRunCard(ctx, userId, groupId);
        return card.rich;
      }
      if (action === "preview") {
        const card = await migrateRefreshCard(ctx, userId, groupId);
        return card.rich;
      }
      return undefined;
    },
  },
  {
    namespace: "status",
    manualCommand: (action, [target], groupId) =>
      action === "proc"
        ? "/status proc"
        : target === groupId
          ? "/status"
          : undefined,
    render: async ({ action, args, userId, groupId }) => {
      // `cb:status:proc` → 进程全套详情（仅全局超管）；`cb:status:view:<群>` → 群状态卡
      if (action === "proc") {
        return processCard(ctx, userId).rich;
      }
      // 按钮带的是内部群 id：直接当目标用，没绑过群号的群反查不出来
      return statusCard(ctx, groupId ?? args[0], userId, ["status"]).rich;
    },
  },
  {
    namespace: "health",
    render: async ({ action, args, userId }) => {
      const key = args[0];
      if (action !== "retry" || !key) {
        return undefined;
      }
      const card = await moduleRetryCard(ctx, userId, key);
      return card.rich;
    },
  },
];
