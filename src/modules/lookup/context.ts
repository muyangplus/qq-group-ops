import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { DisplayNameService } from "../identity/displayNames.js";
import type { IdentityMapService } from "../identity/identityMap.js";
import type { JoinAuditService } from "../join/joinAudit.js";
import type { NotificationService } from "../notifications/notifications.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { UserProfileService } from "../profile/userProfiles.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface LookupContext {
  readonly helpers: CommandHelpers;
  readonly permissions: PermissionService;
  readonly joinAudit: JoinAuditService;
  readonly identityMap: IdentityMapService | undefined;
  readonly display: DisplayNameService | undefined;
  readonly userProfiles: UserProfileService | undefined;
  readonly notifications: NotificationService | undefined;
}
