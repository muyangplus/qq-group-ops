import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { AuditLog } from "../audit/audit.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { PlatformSettingsStore } from "./platformSettings.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface SettingsContext {
  readonly helpers: CommandHelpers;
  /** 平台热配置（`/config`）；未装配时该指令拒绝执行。 */
  readonly platform: PlatformSettingsStore | undefined;
  readonly permissions: PermissionService;
  readonly auditLog: AuditLog;
}
