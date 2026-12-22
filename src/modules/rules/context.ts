import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { RichMessageSender } from "../../bot/richMessages.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { MemberRoster } from "../profile/memberRoster.js";
import type { GroupConfigStore } from "./groupConfig.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface RulesContext {
  readonly helpers: CommandHelpers & {
    /** 班级库（活动学院 / 年级按钮）；未装配时为 undefined。 */
    roster(): MemberRoster | undefined;
  };
  readonly permissions: PermissionService;
  readonly configStore: GroupConfigStore;
  readonly richMessages: RichMessageSender | undefined;
}
