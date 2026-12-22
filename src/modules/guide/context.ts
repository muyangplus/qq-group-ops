import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { RichMessage, RichMessageSender } from "../../bot/richMessages.js";
import type { PrivateFaqService } from "../faq/faqService.js";
import type { DisplayNameService } from "../identity/displayNames.js";
import type { IdentityMapService } from "../identity/identityMap.js";
import type { JoinAuditService } from "../join/joinAudit.js";
import type { EveryoneMentionService } from "../notifications/everyoneMention.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { GroupConfigStore } from "../rules/groupConfig.js";
import type { GroupMessageModeRegistry } from "../rules/groupMessageMode.js";
import type { TestMenuService } from "./testMenu.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface GuideContext {
  readonly helpers: CommandHelpers;
  readonly permissions: PermissionService;
  readonly joinAudit: JoinAuditService;
  readonly configStore: GroupConfigStore;
  readonly groupMessageMode: GroupMessageModeRegistry | undefined;
  readonly identityMap: IdentityMapService | undefined;
  readonly display: DisplayNameService | undefined;
  readonly richMessages: RichMessageSender | undefined;
  readonly everyoneMention: EveryoneMentionService | undefined;
  /** 有问答时私信菜单里才出现「常见问答」。 */
  readonly privateFaq: PrivateFaqService | undefined;
  /** 活动列表卡（菜单的「活动」入口），由活动模块提供。 */
  activityMenu(groupId: string, userId: string): RichMessage;
  /** `/testmenu` 的回调翻页；未装配时不响应。 */
  readonly testMenu: TestMenuService | undefined;
}
