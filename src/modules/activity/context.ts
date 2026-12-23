import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { RichMessageSender } from "../../bot/richMessages.js";
import type { IdentityMapService } from "../identity/identityMap.js";
import type { EveryoneMentionService } from "../notifications/everyoneMention.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { MemberRoster } from "../profile/memberRoster.js";
import type { UserProfileService } from "../profile/userProfiles.js";
import type { ActivityService } from "./activity.js";
import type {
  ActivityCardService,
  ActivityExportLike,
  ActivityStatsLike,
} from "./activityCards.js";
import type { ActivityNotificationService } from "./activityNotifications.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface ActivityContext {
  readonly helpers: CommandHelpers & {
    /** 活动卡片发送器（显式注入 → 富消息 → 通知服务发送器）。 */
    cardSender(): RichMessageSender | undefined;
    /** 班级库（活动学院 / 年级按钮）；未装配时为 undefined。 */
    roster(): MemberRoster | undefined;
    /** 活动统计图片服务；未装配时为 undefined（不生成「统计图片」按钮）。 */
    statsService(): ActivityStatsLike | undefined;
    /** 活动 CSV 导出服务；未装配时为 undefined（不生成「导出 CSV」按钮）。 */
    exportService(): ActivityExportLike | undefined;
    /** 活动通知服务缺失时的内存兜底订阅表（仅「是否已订阅」状态）。 */
    readonly fallbackSubscriptions: Set<string>;
  };
  readonly permissions: PermissionService;
  readonly identityMap: IdentityMapService | undefined;
  readonly userProfiles: UserProfileService | undefined;
  readonly activity: ActivityService | undefined;
  readonly activityCards: ActivityCardService | undefined;
  readonly activityNotifications: ActivityNotificationService | undefined;
  /** 生成「加机器人为好友」的链接；`tag` 会在对方加好友时原样带回，最多 32 字符。 */
  readonly shareLinks: { createShareLink(tag: string): Promise<string> } | undefined;
  readonly everyoneMention: EveryoneMentionService | undefined;
}
