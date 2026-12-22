import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { PlatformSettingsStore } from "../settings/platformSettings.js";
import type { ScheduledAnnouncementService } from "./scheduledAnnouncements.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface AnnouncementsContext {
  readonly helpers: CommandHelpers;
  /** 平台热配置（`/config`）；未装配时该指令拒绝执行。 */
  readonly platform: PlatformSettingsStore | undefined;
  readonly permissions: PermissionService;
  /** 机器人定时发言（`/announce`，本群群管 130）；未装配时该指令拒绝执行。 */
  readonly scheduledAnnouncements: ScheduledAnnouncementService | undefined;
}
