import { createAdminApiModule } from "../adminApi/module.js";
import type { BotModule } from "../bot/botModule.js";
import { createActivityModule } from "../modules/activity/index.js";
import { createAnnouncementsModule } from "../modules/announcements/index.js";
import { createAuditModule } from "../modules/audit/index.js";
import { createBlacklistModule } from "../modules/blacklist/index.js";
import { createFaqModule } from "../modules/faq/index.js";
import { createFeedbackModule } from "../modules/feedback/index.js";
import { createFormsModule } from "../modules/forms/index.js";
import { createGuideModule } from "../modules/guide/index.js";
import { createIdentityModule } from "../modules/identity/index.js";
import { createJoinModule } from "../modules/join/index.js";
import { createLookupModule } from "../modules/lookup/index.js";
import { createNotificationsModule } from "../modules/notifications/index.js";
import { createOpsModule } from "../modules/ops/index.js";
import { createPermissionsModule } from "../modules/permissions/index.js";
import { createPollsModule } from "../modules/polls/index.js";
import { createPrivacyModule } from "../modules/privacy/index.js";
import { createProfileModule } from "../modules/profile/index.js";
import { createRulesModule } from "../modules/rules/index.js";
import { createSanctionsModule } from "../modules/sanctions/index.js";
import { createSettingsModule } from "../modules/settings/index.js";
import type { AppContext } from "./appContext.js";

/** 启用的全部功能模块。新增模块只在这里加一行。 */
export function createModules(ctx: AppContext): BotModule[] {
  return [
    createIdentityModule(ctx),
    createLookupModule(ctx),
    createPermissionsModule(ctx),
    createProfileModule(ctx),
    createAuditModule(ctx),
    createSettingsModule(ctx),
    createRulesModule(ctx),
    createBlacklistModule(ctx),
    createJoinModule(ctx),
    createNotificationsModule(ctx),
    createSanctionsModule(ctx),
    createActivityModule(ctx),
    createAnnouncementsModule(ctx),
    createPollsModule(ctx),
    createFormsModule(ctx),
    createFeedbackModule(ctx),
    createPrivacyModule(ctx),
    createOpsModule(ctx),
    createFaqModule(ctx),
    createGuideModule(ctx),
    createAdminApiModule(ctx),
  ];
}
