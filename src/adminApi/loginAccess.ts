import { PermissionLevel, PlatformLevel } from "../kernel/enums.js";
import type { AdminApiReadAccess } from "./contract/index.js";

/**
 * 谁能登录管理后台（ADR-0093）。
 *
 * 全局超管始终可以；「群管理员登录后台」开着时，在任意一个群里是审核员（120）及以上的人也可以。
 * 登录后能看能改什么，由每个接口按群判定，与这里无关。
 */
export function mayUseAdminApi(
  access: AdminApiReadAccess,
  groupLogin: boolean,
): boolean {
  if (access.platformLevel >= PlatformLevel.GlobalSuperAdmin) {
    return true;
  }
  return (
    groupLogin &&
    access.groups.some((group) => group.level >= PermissionLevel.Moderator)
  );
}

export const LOGIN_ACCESS_REVOKED =
  "当前账号没有可管理的群，或全局超管已关闭群管理员登录。如需使用，请联系全局超管。";
