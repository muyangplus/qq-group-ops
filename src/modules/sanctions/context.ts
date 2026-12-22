import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { AppealService } from "./appeals.js";
import type { ModerationNotifier } from "./moderationNotifier.js";
import type { PunishmentService } from "./punishments.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface SanctionsContext {
  readonly helpers: CommandHelpers;
  readonly permissions: PermissionService;
  /** §B7 处罚记录与卡片动作。 */
  readonly punishments: PunishmentService | undefined;
  /** §B8 申诉记录。 */
  readonly appeals: AppealService | undefined;
  /** 处罚 / 申诉的私信卡片渲染与推送。 */
  readonly moderationNotifier: ModerationNotifier | undefined;
}
