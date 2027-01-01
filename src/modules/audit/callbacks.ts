import type { CallbackDefinition } from "../../bot/botModule.js";
import { withPage } from "../../bot/manualCommands.js";
import type { AuditContext } from "./context.js";
import { auditCard } from "./auditCommands.js";

/**
 * 按钮回调（`cb:<namespace>:<action>[:args]`）。
 *
 * 每个被调用的卡片函数都会**重新做权限校验**，不能信按钮（见 docs/CARD-STANDARD.md §5）。
 */
export const auditCallbacks = (ctx: AuditContext): CallbackDefinition[] => [
  {
    namespace: "audit",
    health: "audit",
    manualCommand: (_action, [target, limit = "20", page], groupId) =>
      target === groupId ? withPage(`/audit ${limit}`, page) : undefined,
    render: async ({ args, userId }) => {
      const [targetGroupId, limit, page] = args;
      if (!targetGroupId) {
        return undefined;
      }
      return auditCard(
        ctx,
        targetGroupId,
        userId,
        Number.parseInt(page ?? "1", 10) || 1,
        Number.parseInt(limit ?? "20", 10) || 20,
      ).rich;
    },
  },
];
