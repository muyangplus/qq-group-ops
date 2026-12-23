import type { FastifyInstance } from "fastify";

import type { AdminApiRouteContext } from "../http/routeContext.js";
import { registerActivityRoutes } from "./activities.js";
import { registerAliasRoutes } from "./aliases.js";
import { registerAnnouncementRoutes } from "./announcements.js";
import { registerAuditRoutes } from "./audit.js";
import { registerBlacklistRoutes } from "./blacklist.js";
import { registerFeedbackRoutes } from "./feedback.js";
import { registerFormRoutes } from "./forms.js";
import { registerJoinRoutes } from "./join.js";
import { registerJoinListRoutes } from "./joinList.js";
import { registerNotifyRoutes } from "./notify.js";
import { registerOpsRoutes } from "./ops.js";
import { registerPeopleRoutes } from "./people.js";
import { registerPermissionRoutes } from "./permissions.js";
import { registerPrivateRoutes } from "./private.js";
import { registerReportRoutes } from "./reports.js";
import { registerRuleRoutes } from "./rules.js";
import { registerSanctionRoutes } from "./sanctions.js";
import { registerSettingsRoutes } from "./settings.js";
import { registerTokenRoutes } from "./tokens.js";

/**
 * 全部业务端点（`/api/*`）。
 *
 * 路由只做「取参数 → 调数据源 / 写操作 → 序列化」：写操作的权限判据、领域服务调用与审计
 * 都在 `backend/` 里，抛出的 `AdminApiRequestError` 由 `http/failures.ts` 映射成状态码。
 * 新端点要同时在 `scopes.ts` 登记 scope。
 */
export function registerApiRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  registerOpsRoutes(app, ctx);
  registerSettingsRoutes(app, ctx);
  registerTokenRoutes(app, ctx);
  registerPermissionRoutes(app, ctx);
  registerAuditRoutes(app, ctx);
  registerReportRoutes(app, ctx);
  registerJoinRoutes(app, ctx);
  registerJoinListRoutes(app, ctx);
  registerRuleRoutes(app, ctx);
  registerSanctionRoutes(app, ctx);
  registerBlacklistRoutes(app, ctx);
  registerPeopleRoutes(app, ctx);
  registerNotifyRoutes(app, ctx);
  registerActivityRoutes(app, ctx);
  registerAnnouncementRoutes(app, ctx);
  registerAliasRoutes(app, ctx);
  registerPrivateRoutes(app, ctx);
  registerFormRoutes(app, ctx);
  registerFeedbackRoutes(app, ctx);
}
