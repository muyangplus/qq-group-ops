import { createActivitiesBackend } from "./backend/activities.js";
import { createAliasesBackend } from "./backend/aliases.js";
import { createAnnouncementsBackend } from "./backend/announcements.js";
import { createAuditBackend } from "./backend/audit.js";
import { createBlacklistBackend } from "./backend/blacklist.js";
import { createBackendContext } from "./backend/context.js";
import { createFeedbackBackend } from "./backend/feedback.js";
import { createFormsBackend } from "./backend/forms.js";
import { createIdentitiesBackend } from "./backend/identities.js";
import { createJoinBackend } from "./backend/join.js";
import { createNotifyBackend } from "./backend/notify.js";
import { createOpsBackend } from "./backend/ops.js";
import { createPeopleBackend } from "./backend/people.js";
import { createPermissionsBackend } from "./backend/permissions.js";
import { createJoinListBackend } from "./backend/joinList.js";
import { createPrivateBackend } from "./backend/private.js";
import { createReportsBackend } from "./backend/reports.js";
import { createRulesBackend } from "./backend/rules.js";
import { createSanctionsBackend } from "./backend/sanctions.js";
import { createSettingsBackend } from "./backend/settings.js";
import { createTokensBackend } from "./backend/tokens.js";
import type { AdminApiBackend, AdminApiBackendDeps } from "./backend/types.js";

export type { AdminApiBackend, AdminApiBackendDeps } from "./backend/types.js";

/**
 * 把管理 API 接到**真实服务图**上（E1-d）。
 *
 * 为什么不再直接读仓储：写端点必须走与指令层同一个入口（`JoinApprovalService` /
 * `GroupConfigStore.setOverride` / `ActivityService`），否则会出现「管理面写进库、
 * 机器人内存态还是旧的」这种两份状态互相覆盖的问题（见 docs/ADMIN-API.md §2）。
 * 读端点的**权威来源**因此也是内存态服务（`auditLog.all()`、`configStore.listOverrides()`），
 * 只有「话题订阅计数」「原始 settings 行」这类纯聚合才直接读仓储。
 *
 * 权限判据与指令层保持一致：入群审批 / 活动 / 规则都要**本群群管理员 130**，
 * 全局规则（`__default__`）要**平台超管 240**；越权抛 403 并写一条审计。
 */
export function createAdminApiBackend(deps: AdminApiBackendDeps): AdminApiBackend {
  const ctx = createBackendContext(deps);
  const join = createJoinBackend(ctx);
  const sanctions = createSanctionsBackend(ctx);
  return {
    ...createActivitiesBackend(ctx),
    ...createAliasesBackend(ctx),
    ...createAnnouncementsBackend(ctx),
    ...createAuditBackend(ctx),
    ...createBlacklistBackend(ctx),
    ...createFeedbackBackend(ctx),
    ...createFormsBackend(ctx),
    ...createIdentitiesBackend(ctx),
    ...join,
    ...createNotifyBackend(ctx),
    ...createOpsBackend(ctx),
    ...createPeopleBackend(ctx, { ...join, ...sanctions }),
    ...createPermissionsBackend(ctx),
    ...createJoinListBackend(ctx),
    ...createPrivateBackend(ctx),
    ...createReportsBackend(ctx),
    ...createRulesBackend(ctx),
    ...sanctions,
    ...createSettingsBackend(ctx),
    ...createTokensBackend(ctx),
  };
}
