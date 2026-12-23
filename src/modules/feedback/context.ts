import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { FeedbackService } from "./feedbackService.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface FeedbackContext {
  readonly helpers: CommandHelpers;
  readonly permissions: PermissionService;
  /** 举报和意见箱；未装配时该指令拒绝执行。 */
  readonly feedback: FeedbackService | undefined;
}
