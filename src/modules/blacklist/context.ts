import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { BlacklistService } from "./blacklist.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface BlacklistContext {
  readonly helpers: CommandHelpers;
  readonly permissions: PermissionService;
  /** §A5 黑名单（本群 / 全局）。 */
  readonly blacklist: BlacklistService | undefined;
}
