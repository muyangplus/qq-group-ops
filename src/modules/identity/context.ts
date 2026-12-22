import type { PermissionService } from "../permissions/permissions.js";
import type { DisplayNameService } from "./displayNames.js";
import type { IdentityMapService } from "./identityMap.js";

/** 展示名与目标解析只需要的两项（只读）。 */
export interface IdentityLookup {
  readonly identityMap: IdentityMapService | undefined;
  readonly display: DisplayNameService | undefined;
}

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface IdentityContext {
  readonly permissions: PermissionService;
  readonly identityMap: IdentityMapService | undefined;
  readonly display: DisplayNameService | undefined;
}
