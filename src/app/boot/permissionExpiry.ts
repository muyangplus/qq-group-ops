import { randomUUID } from "node:crypto";

import { AuditStatus } from "../../kernel/enums.js";
import type { AuditLog } from "../../modules/audit/audit.js";
import { PERMISSION_ROLE_LABELS } from "../../modules/permissions/permissionRoles.js";
import type { PermissionGrantScope } from "../../modules/permissions/permissionRepository.js";
import type { PermissionService } from "../../modules/permissions/permissions.js";

const EXPIRY_ACTOR_ID = "system:expired";

const ROLE_LABELS: Record<PermissionGrantScope, string> = {
  super_admin: PERMISSION_ROLE_LABELS.group_super,
  group_admin: PERMISSION_ROLE_LABELS.group_admin,
  moderator: PERMISSION_ROLE_LABELS.moderator,
};

/** 清掉到期的群内授权并逐条写审计（权限在到点那一刻就已经失效，这里只是收尾）。 */
export function removeExpiredPermissions(
  permissions: PermissionService,
  auditLog: AuditLog,
): number {
  const removed = permissions.removeExpired();
  for (const grant of removed) {
    auditLog.append({
      recordId: randomUUID(),
      groupId: grant.groupId,
      actorId: EXPIRY_ACTOR_ID,
      targetUserId: grant.userId,
      action: "permission:expire",
      status: AuditStatus.Executed,
      reason: `${ROLE_LABELS[grant.scope]}到期自动撤销`,
      createdAt: new Date(),
    });
  }
  return removed.length;
}
