import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { AuditLog } from "../audit/audit.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { PrivacyService } from "./privacy.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface PrivacyContext {
  readonly helpers: CommandHelpers;
  readonly permissions: PermissionService;
  readonly auditLog: AuditLog;
  /** 个人数据匿名化 / 导出（`/data`，仅全局超管、只私信）；未装配时该指令拒绝执行。 */
  readonly privacy: PrivacyService | undefined;
}
