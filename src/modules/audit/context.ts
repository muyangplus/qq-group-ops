import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { RichMessageSender } from "../../bot/richMessages.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { AuditLog } from "./audit.js";
import type { ExportService } from "./export.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface AuditContext {
  readonly helpers: CommandHelpers;
  readonly permissions: PermissionService;
  readonly auditLog: AuditLog;
  /** §B6 审核日志 CSV 导出（脱敏 + 权限校验在 ExportService 内）。 */
  readonly exportService: ExportService | undefined;
  readonly richMessages: RichMessageSender | undefined;
}
