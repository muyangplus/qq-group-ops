import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { PermissionService } from "./permissions.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface PermissionsContext {
  readonly helpers: CommandHelpers;
  readonly permissions: PermissionService;
}
