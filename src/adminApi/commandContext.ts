import type { AdminApiLinkService } from "./loginLink.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface AdminApiContext {
  /** 管理后台登录令牌签发（`/admin login`，仅全局超管、只私信）。 */
  readonly adminApi: AdminApiLinkService | undefined;
}
