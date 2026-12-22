import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { PollService } from "./pollService.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface PollsContext {
  readonly helpers: CommandHelpers;
  readonly permissions: PermissionService;
  /** 群投票；未装配时该指令拒绝执行。 */
  readonly polls: PollService | undefined;
}
