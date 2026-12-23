import { expiryAfterDays, expiryText } from "../../kernel/expiry.js";
import { getLogger } from "../../kernel/logger.js";
import {
  PERMISSION_ROLES,
  PERMISSION_ROLE_LABELS,
  type PermissionRole,
  grantPermissionRole,
  isGlobalPermissionRole,
  listPermissionRole,
  permissionExpiry,
  revokePermissionRole,
} from "../../modules/permissions/permissionRoles.js";
import type {
  AdminApiPermissionMember,
  AdminApiPermissionRoleList,
  AdminApiPermissionsReaders,
  AdminApiPermissionsWriters,
} from "../contract/index.js";
import { badRequest } from "../errors.js";
import { describePermissions } from "../permissions.js";
import { orBadRequest, type AdminApiBackendContext } from "./context.js";
import type { AdminApiBackend } from "./types.js";

const log = getLogger("admin-api");

export function createPermissionsBackend(
  ctx: AdminApiBackendContext,
): AdminApiPermissionsReaders & AdminApiPermissionsWriters &
  Pick<AdminApiBackend, "permissionsOf" | "userRefOf"> {
  const { deps, entities, audit, requireGlobalSuperAdmin, resolveUser } = ctx;

  /** 权限成员：`userId` + 展示信息。 */
  const permissionMembers = (
    role: PermissionRole,
    groupId: string | undefined,
  ): AdminApiPermissionMember[] =>
    listPermissionRole(deps.permissions, role, groupId).map((userId) => {
      const expiresAt = permissionExpiry(deps.permissions, role, groupId, userId);
      return {
        userId,
        user: entities.user(userId),
        ...(expiresAt ? { expiresAt: expiresAt.toISOString() } : {}),
      };
    });

  /** 权限目标（群）：内部群 ID / #群短码 / 群号；认不出来按内部群 ID 原样。 */
  const resolvePermissionGroup = (raw: string | undefined): string => {
    const value = (raw ?? "").trim();
    if (value.length === 0) {
      throw badRequest("群角色需要 group（内部群 ID / #群短码 / 群号）。");
    }
    return deps.identityMap?.resolveGroupId(value) ?? value;
  };

  return {
    permissionsOf: async (userId) => {
      // 群集合 = 有授权行的群 ∪ 有规则覆盖的群 ∪ **绑过群号的群**；
      // 与只读巡检模式口径一致（后者同样从 `group_configs` / `identity_bindings` 取）。
      // 第三个来源是必须的：刚 `/bind group` 完、还没写过任何规则或授权行的群，
      // 以前**不会**出现在后台的群列表里（真机报过：`/whois` 查得到这个群，
      // 管理平台里却只有别的群）—— 群列表是「这个机器人管得到的群」，
      // 绑定表就是这份权威来源；`describePermissions` 只保留本人 ≥120 的群，不会越权展示。
      const boundGroupIds = ((await deps.identityBindings?.findAll("group")) ?? [])
        .filter((row) => row.kind === "group")
        .map((row) => row.officialId);
      const groupIds = new Set<string>([
        ...deps.permissions.listModeratedGroups(userId),
        ...deps.configStore.listOverrideSummaries().map((row) => row.groupId),
        ...boundGroupIds,
      ]);
      return describePermissions(deps.permissions, userId, [...groupIds], entities);
    },

    userRefOf: (userId) => entities.user(userId),

    permissions: async (options) => {
      const service = deps.permissions;
      const granted = service.listGrantedGroups();
      const groupIds = [
        ...new Set([
          ...granted,
          ...(options.group !== undefined ? [options.group] : []),
        ]),
      ].sort();
      const roleList = (
        role: PermissionRole,
        groupId?: string,
      ): AdminApiPermissionRoleList => ({
        role,
        roleLabel: PERMISSION_ROLE_LABELS[role],
        members: permissionMembers(role, groupId),
      });
      return {
        groups: groupIds.map((groupId) => ({
          groupId,
          group: entities.group(groupId),
        })),
        global: [roleList("super")],
        ...(options.group !== undefined
          ? {
              group: {
                group: entities.group(options.group),
                roles: [
                  roleList("group_super", options.group),
                  roleList("group_admin", options.group),
                  roleList("moderator", options.group),
                ],
              },
            }
          : {}),
      };
    },

    /**
     * 授予 / 撤销角色（平台超管 240）：与指令层 `/perm grant|revoke` **同一个 `PermissionService`**。
     *
     * 与指令层的差别只有两处（都是管理面独有的护栏）：
     * - 管理员**不能撤销自己的全局超管**（浏览器里点一下就把自己锁死，没有回滚入口）；
     * - 撤销一个本来就没有的授权时**如实回 `changed: false`**（审计记 rejected），
     *   而不是像卡片那样统一说「已更新权限」。
     */
    setPermission: async (input) => {
      requireGlobalSuperAdmin(input.actorId, "配置权限");
      const { action } = input;
      const role = input.role.trim();
      if (!PERMISSION_ROLES.includes(role as PermissionRole)) {
        throw badRequest(
          `未知角色：${role || "（空）"}（可用：${PERMISSION_ROLES.join(" / ")}）。`,
        );
      }
      const typedRole = role as PermissionRole;
      const groupId = isGlobalPermissionRole(typedRole)
        ? undefined
        : resolvePermissionGroup(input.group);
      const userId = resolveUser(input.userId);
      if (action === "revoke" && typedRole === "super" && userId === input.actorId) {
        throw badRequest(
          "不能撤销自己的全局超级管理员：改完你就没有权限再改回来了（要让另一个超管来撤）。",
        );
      }
      const before = listPermissionRole(deps.permissions, typedRole, groupId);
      const had = before.includes(userId);
      const oldExpiry = permissionExpiry(deps.permissions, typedRole, groupId, userId);
      const expiresAt = expiryAfterDays(input.days, ctx.now());
      if (action === "grant") {
        orBadRequest(() =>
          grantPermissionRole(deps.permissions, typedRole, groupId, userId, expiresAt),
        );
      } else {
        // 领域层的护栏（例如「不能撤销最后一个超级管理员」）原话给界面
        orBadRequest(() =>
          revokePermissionRole(deps.permissions, typedRole, groupId, userId),
        );
      }
      const changed =
        action === "grant"
          ? !had || oldExpiry?.getTime() !== expiresAt?.getTime()
          : had;
      const term = action === "grant" && expiresAt ? `，${expiryText(expiresAt)}` : "";
      const roleLabel = PERMISSION_ROLE_LABELS[typedRole];
      const scopeLabel =
        groupId === undefined ? "全局" : entities.group(groupId).label;
      const target = entities.user(userId);
      audit({
        groupId: groupId ?? "",
        actorId: input.actorId,
        action: action === "grant" ? "admin_api:perm_grant" : "admin_api:perm_revoke",
        ok: changed,
        reason: `${roleLabel}（${scopeLabel}）${action === "grant" ? "授予" : "撤销"} ${
          target.label
        }${term}${changed ? "" : "（未改动：本来就是这个状态）"}`,
      });
      log.warn("admin api changed permission", {
        action,
        role: typedRole,
        groupId: groupId ?? "all",
        userId,
        actorId: input.actorId,
        changed,
      });
      return {
        action,
        role: typedRole,
        roleLabel,
        ...(groupId !== undefined ? { group: entities.group(groupId) } : {}),
        target,
        changed,
        members: permissionMembers(typedRole, groupId),
        message: permissionChangeMessage(
          action,
          changed,
          target.label,
          `${roleLabel}（${scopeLabel}）`,
          term,
        ),
      };
    },
  };
}

/** 回执文案：没改动时如实说「本来就是这个状态」。 */
function permissionChangeMessage(
  action: "grant" | "revoke",
  changed: boolean,
  target: string,
  role: string,
  /** 「，2027-01-22 09:30 到期」；永久时为空串。 */
  term: string,
): string {
  if (action === "grant") {
    return changed
      ? `已授予 ${target} ${role}${term}。`
      : `${target} 本来就有 ${role}，未改动。`;
  }
  return changed
    ? `已撤销 ${target} 的 ${role}。`
    : `${target} 本来就没有 ${role}，未改动。`;
}
