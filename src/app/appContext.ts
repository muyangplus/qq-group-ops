import type { AdminApiContext } from "../adminApi/commandContext.js";
import type { ActivityContext } from "../modules/activity/context.js";
import type { AnnouncementsContext } from "../modules/announcements/context.js";
import type { AuditContext } from "../modules/audit/context.js";
import type { BlacklistContext } from "../modules/blacklist/context.js";
import type { FaqContext } from "../modules/faq/context.js";
import type { FeedbackContext } from "../modules/feedback/context.js";
import type { FormsContext } from "../modules/forms/context.js";
import type { GuideContext } from "../modules/guide/context.js";
import type {
  IdentityContext,
  IdentityLookup,
} from "../modules/identity/context.js";
import type { JoinContext } from "../modules/join/context.js";
import type { LookupContext } from "../modules/lookup/context.js";
import type { NotificationsContext } from "../modules/notifications/context.js";
import type { OpsContext } from "../modules/ops/context.js";
import type { PermissionsContext } from "../modules/permissions/context.js";
import type { PollsContext } from "../modules/polls/context.js";
import type { PrivacyContext } from "../modules/privacy/context.js";
import type { ProfileContext } from "../modules/profile/context.js";
import type { RulesContext } from "../modules/rules/context.js";
import type { SanctionsContext } from "../modules/sanctions/context.js";
import type { SettingsContext } from "../modules/settings/context.js";

/**
 * 全部模块依赖的并集。**只允许 `app/` 使用**：
 * 模块自己只能引用各自的 `XxxContext`，需要新依赖就在那里加字段，
 * 这里会自动跟上，装配缺了会在类型检查时报错。
 */
export type AppContext = IdentityLookup &
  IdentityContext &
  LookupContext &
  PermissionsContext &
  ProfileContext &
  AuditContext &
  SettingsContext &
  RulesContext &
  BlacklistContext &
  JoinContext &
  NotificationsContext &
  SanctionsContext &
  ActivityContext &
  AnnouncementsContext &
  PollsContext &
  FormsContext &
  FeedbackContext &
  PrivacyContext &
  OpsContext &
  FaqContext &
  GuideContext &
  AdminApiContext;
