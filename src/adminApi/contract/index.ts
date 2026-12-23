import type {
  AdminApiActivitiesReaders,
  AdminApiActivitiesWriters,
} from "./activities.js";
import type { AdminApiAliasesReaders, AdminApiAliasesWriters } from "./aliases.js";
import type {
  AdminApiAnnouncementsReaders,
  AdminApiAnnouncementsWriters,
} from "./announcements.js";
import type { AdminApiAuditWriters } from "./audit.js";
import type {
  AdminApiBlacklistReaders,
  AdminApiBlacklistWriters,
} from "./blacklist.js";
import type { AdminApiFeedbackReaders, AdminApiFeedbackWriters } from "./feedback.js";
import type { AdminApiFormsReaders, AdminApiFormsWriters } from "./forms.js";
import type { AdminApiIdentitiesReaders } from "./identities.js";
import type { AdminApiJoinReaders, AdminApiJoinWriters } from "./join.js";
import type { AdminApiJoinListReaders, AdminApiJoinListWriters } from "./joinList.js";
import type { AdminApiNotifyReaders, AdminApiNotifyWriters } from "./notify.js";
import type { AdminApiOpsReaders, AdminApiOpsWriters } from "./ops.js";
import type { AdminApiPeopleReaders } from "./people.js";
import type {
  AdminApiPermissionsReaders,
  AdminApiPermissionsWriters,
} from "./permissions.js";
import type { AdminApiPrivateReaders, AdminApiPrivateWriters } from "./private.js";
import type { AdminApiReportsReaders, AdminApiReportsWriters } from "./reports.js";
import type { AdminApiRulesReaders, AdminApiRulesWriters } from "./rules.js";
import type {
  AdminApiSanctionsReaders,
  AdminApiSanctionsWriters,
} from "./sanctions.js";
import type { AdminApiSettingsWriters } from "./settings.js";
import type { AdminApiTokensReaders, AdminApiTokensWriters } from "./tokens.js";

export type * from "./activities.js";
export type * from "./aliases.js";
export type * from "./announcements.js";
export type * from "./audit.js";
export type * from "./blacklist.js";
export type * from "./common.js";
export type * from "./feedback.js";
export type * from "./forms.js";
export type * from "./identities.js";
export type * from "./join.js";
export type * from "./joinList.js";
export type * from "./notify.js";
export type * from "./ops.js";
export type * from "./people.js";
export type * from "./permissions.js";
export type * from "./private.js";
export type * from "./reports.js";
export type * from "./rules.js";
export type * from "./sanctions.js";
export type * from "./settings.js";
export type * from "./tokens.js";
export type {
  AdminApiReportActivityRow,
  AdminApiReportDailyPoint,
  AdminApiReportGroupRow,
  AdminApiReportTotals,
  AdminApiReportsView,
} from "../reports.js";
export type { AdminApiSettingItem, AdminApiSettingsView } from "../settings.js";

/**
 * 读端点的数据源。
 *
 * 带 `?` 的成员没装配时，对应端点回 503（只读巡检进程只装配一部分）。
 */
export interface AdminApiReaders
  extends AdminApiActivitiesReaders,
    AdminApiAliasesReaders,
    AdminApiAnnouncementsReaders,
    AdminApiBlacklistReaders,
    AdminApiFeedbackReaders,
    AdminApiFormsReaders,
    AdminApiIdentitiesReaders,
    AdminApiJoinReaders,
    AdminApiJoinListReaders,
    AdminApiNotifyReaders,
    AdminApiOpsReaders,
    AdminApiPeopleReaders,
    AdminApiPermissionsReaders,
    AdminApiPrivateReaders,
    AdminApiReportsReaders,
    AdminApiRulesReaders,
    AdminApiSanctionsReaders,
    AdminApiTokensReaders {}

/**
 * 写端点（E1-d）。
 *
 * HTTP 层只做「取参数 → 调 writer → 序列化」，权限判据、领域服务调用与审计都在
 * writer 里（见 `backend/`）：这条边界让 HTTP 层不必重复实现业务规则，
 * 也让「只读巡检模式」（不装 writers）天然写不了任何东西。
 */
export interface AdminApiWriters
  extends AdminApiActivitiesWriters,
    AdminApiAliasesWriters,
    AdminApiAnnouncementsWriters,
    AdminApiAuditWriters,
    AdminApiBlacklistWriters,
    AdminApiFeedbackWriters,
    AdminApiFormsWriters,
    AdminApiJoinWriters,
    AdminApiJoinListWriters,
    AdminApiNotifyWriters,
    AdminApiOpsWriters,
    AdminApiPermissionsWriters,
    AdminApiPrivateWriters,
    AdminApiReportsWriters,
    AdminApiRulesWriters,
    AdminApiSanctionsWriters,
    AdminApiSettingsWriters,
    AdminApiTokensWriters {}
