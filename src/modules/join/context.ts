import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { GroupConfigStore } from "../rules/groupConfig.js";
import type { JoinApprovalService } from "./joinApproval.js";
import type { JoinAuditService } from "./joinAudit.js";
import type { JoinRequestSyncService } from "./joinAuditSync.js";
import type { MemberChangeService } from "./memberChanges.js";
import type { JoinRuleEvaluator } from "./joinRules.js";

/** 入群申请推送端口：由通知模块实现（本模块不反向依赖它）。 */
export interface JoinRequestNotifier {
  notifyJoinRequest(push: {
    groupId: string;
    requestId: string;
    userId: string;
    reason: string;
  }): Promise<unknown>;
}

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface JoinContext {
  readonly helpers: CommandHelpers;
  readonly permissions: PermissionService;
  readonly joinAudit: JoinAuditService;
  readonly configStore: GroupConfigStore;
  readonly joinApproval: JoinApprovalService;
  readonly joinSync: JoinRequestSyncService;
  readonly memberChanges: MemberChangeService | undefined;
  readonly joinRules: JoinRuleEvaluator | undefined;
  readonly notifications: JoinRequestNotifier | undefined;
}
