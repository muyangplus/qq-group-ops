import { resolveGroupScope } from "../../bot/groupScope.js";
import { type CommandResult, normalize } from "../../bot/commandKit.js";
import type { PermissionsContext } from "./context.js";
import { describeLevel, PermissionLevel, PlatformLevel } from "../../kernel/enums.js";
import {
  EXPIRY_DAYS_ERROR,
  expiryAfterDays,
  expiryText,
  isExpiryDays,
  parseDaysToken,
} from "../../kernel/expiry.js";
import { getLogger } from "../../kernel/logger.js";
import {
  grantPermissionRole,
  listPermissionRole,
  permissionExpiry,
  type PermissionRole,
  revokePermissionRole,
} from "./permissionRoles.js";
import { GROUP_SUPER_ROLES, PERM_USAGE } from "./permissionUsage.js";

/** `/myperm` 与 `/perm`：权限查询、授予 / 撤销、列表格式化。 */

const log = getLogger("admin-commands");

export function handleMyPermission(
  ctx: PermissionsContext,
  groupId: string | undefined,
  userId: string,
): CommandResult {
  const level = ctx.permissions.levelFor(userId, groupId);
  const scope = groupId ?? "";
  const mark = (ok: boolean): string => (ok ? "\u2713" : "\u2717");
  // 文案要求：只留两行（等级 + 能力标记），说明类文字一律进按钮 / 帮助
  const flags = [
    `审批 ${mark(ctx.permissions.meetsInGroup(userId, scope, PermissionLevel.GroupAdmin))}`,
    `规则 ${mark(ctx.permissions.meetsInGroup(userId, scope, PermissionLevel.GroupAdmin))}`,
    `审核 ${mark(ctx.permissions.meetsInGroup(userId, scope, PermissionLevel.Moderator))}`,
    `导出 ${mark(ctx.permissions.meetsInGroup(userId, scope, PermissionLevel.GroupAdmin))}`,
    ...(ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)
      ? ["配置权限 \u2713"]
      : []),
  ].join(" \u00b7 ");
  const scopeLabel =
    groupId && ctx.permissions.isGroupSuperAdmin(userId, groupId)
      ? "（本群超管）"
      : ctx.permissions.isSuperAdmin(userId)
        ? "（全局超管）"
        : "";
  return {
    ok: true,
    text: [`权限等级：${describeLevel(level)}${scopeLabel}`, flags].join("\n"),
  };
}

export function handlePermissionConfig(
  ctx: PermissionsContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): CommandResult {
  if (!ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)) {
    log.warn("permission config denied", { groupId, userId });
    return { ok: false, text: "权限不足：仅超级管理员可以配置权限。" };
  }

  const action = normalize(parts[1]);
  if (!action || action === "list" || action === "列表") {
    const scope = resolveGroupScope(ctx.helpers, {
      groupId,
      userId,
      args: parts.slice(2),
      level: PermissionLevel.SuperAdmin,
      title: "权限配置",
      command: "/perm list",
      intro: () =>
        `全局超级管理员：${ctx.helpers.displayUsers(ctx.permissions.listSuperAdmins())}\n\n请选择要查看权限的群：`,
    });
    if (scope.kind === "card") {
      return scope.card;
    }
    const targetGroupId =
      scope.kind === "group"
        ? scope.groupId
        : ctx.helpers.resolveTargetGroupId(groupId, parts[2]);
    return {
      ok: true,
      text: formatPermissionList(ctx, targetGroupId),
    };
  }

  const role = normalize(parts[2]);
  const isSuperRole = role === "super" || role === "超管";
  const isGroupSuperRole = GROUP_SUPER_ROLES.has(role);
  let targetGroupId: string | undefined;
  let targetUserId: string | undefined;

  if (isSuperRole) {
    targetUserId = ctx.helpers.resolveUserId(parts[3]);
  } else if (isGroupSuperRole) {
    targetGroupId = groupId ?? ctx.helpers.resolveTargetGroupId(undefined, parts[3]);
    targetUserId = ctx.helpers.resolveUserId(groupId ? parts[3] : parts[4]);
  } else {
    targetGroupId = ctx.helpers.resolveTargetGroupId(groupId, parts[3]);
    targetUserId = ctx.helpers.resolveUserId(groupId ? parts[3] : parts[4]);
  }

  if (!role) {
    return { ok: false, text: PERM_USAGE };
  }

  if (!isSuperRole && !targetGroupId) {
    return {
      ok: false,
      text: "私信中配置群角色需要提供群号或 #群短码。",
    };
  }

  if (!targetUserId) {
    return { ok: false, text: PERM_USAGE };
  }

  const isGrant = action === "grant" || action === "授予";
  // 用户后面那一格：群里和全局超管是第 5 个词，私信里多一格群号
  const rawDays = parts[isSuperRole || groupId ? 4 : 5];
  const days = parseDaysToken(rawDays);
  // 写了又认不出来就不执行：按永久授予会比操作者想的多给权限
  if (isGrant && rawDays !== undefined && !isExpiryDays(days)) {
    return {
      ok: false,
      text: `没看懂「${rawDays}」：到期时间写成「30天」。${EXPIRY_DAYS_ERROR}`,
    };
  }

  try {
    if (isGrant) {
      grantRole(ctx, targetGroupId, role, targetUserId, expiryAfterDays(days));
    } else if (action === "revoke" || action === "撤销") {
      revokeRole(ctx, targetGroupId, role, targetUserId);
    } else {
      return { ok: false, text: PERM_USAGE };
    }
  } catch (error) {
    log.warn("permission config failed", {
      groupId,
      userId,
      action,
      role,
      targetUserId,
      error: String(error),
    });
    return { ok: false, text: `权限配置失败：${String(error)}` };
  }

  log.info("permission config updated", {
    groupId: targetGroupId,
    userId,
    action,
    role,
    targetUserId,
  });
  return {
    ok: true,
    text: `已更新权限：${role} ${ctx.helpers.displayUser(targetUserId)}\n\n${formatPermissionList(ctx, targetGroupId)}`,
  };
}

export function formatPermissionList(ctx: PermissionsContext, groupId?: string): string {
  /** 成员列表；有到期时间的在名字后面写明。 */
  const membersOf = (role: PermissionRole): string => {
    const userIds = listPermissionRole(ctx.permissions, role, groupId);
    const expiries = userIds.map((userId) =>
      expiryText(permissionExpiry(ctx.permissions, role, groupId, userId)),
    );
    return expiries.some((text) => text !== undefined)
      ? userIds
          .map((userId, index) => {
            const expiry = expiries[index];
            return ctx.helpers.displayUser(userId) + (expiry ? `（${expiry}）` : "");
          })
          .join("、")
      : ctx.helpers.displayUsers(userIds);
  };
  const lines = [`全局超级管理员：${ctx.helpers.displayUsers(ctx.permissions.listSuperAdmins())}`];
  if (groupId) {
    const label = ctx.helpers.displayGroup(groupId);
    lines.push(
      `本群超级管理员（${label}）：${membersOf("group_super")}`,
    );
    lines.push(
      `群管理员（${label}）：${membersOf("group_admin")}`,
    );
    lines.push(
      `审核员（${label}）：${membersOf("moderator")}`,
    );
  } else {
    lines.push("本群超级管理员：私信中请指定 group_openid");
    lines.push("群管理员：私信中请指定 group_openid");
    lines.push("审核员：私信中请指定 group_openid");
  }
  return lines.join("\n");
}

export function grantRole(
  ctx: PermissionsContext,
  groupId: string | undefined,
  role: string,
  targetUserId: string,
  expiresAt?: Date,
): void {
  grantPermissionRole(
    ctx.permissions,
    resolveRole(role),
    groupId,
    targetUserId,
    expiresAt,
  );
}

export function revokeRole(
  ctx: PermissionsContext,
  groupId: string | undefined,
  role: string,
  targetUserId: string,
): void {
  revokePermissionRole(
    ctx.permissions,
    resolveRole(role),
    groupId,
    targetUserId,
  );
}

/**
 * 指令层的角色写法（含中文别名）→ 规范角色。
 *
 * 别名表放在这里（而不是共享模块）是因为它属于**指令层的输入习惯**：
 * 管理 API 只收规范角色，`/perm` 才需要认 `超管` / `gsuper` / `管理员` / `审核员`。
 */
function resolveRole(role: string): PermissionRole {
  if (role === "super" || role === "超管") {
    return "super";
  }
  if (GROUP_SUPER_ROLES.has(role)) {
    return "group_super";
  }
  if (role === "admin" || role === "管理员") {
    return "group_admin";
  }
  if (role === "mod" || role === "审核员") {
    return "moderator";
  }
  throw new Error(`未知角色：${role}`);
}
