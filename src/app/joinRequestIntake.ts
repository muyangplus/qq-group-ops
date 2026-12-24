import { formatError } from "../kernel/errors.js";
import { getLogger } from "../kernel/logger.js";
import type {
  JoinApprovalService,
  JoinRuleOutcome,
} from "../modules/join/joinApproval.js";
import type { JoinRequestDecision } from "../modules/join/joinRequestCard.js";
import type { JoinRequestPush } from "../modules/notifications/joinRequestNotifier.js";
import type { NotificationService } from "../modules/notifications/notifications.js";

const log = getLogger("join-intake");

const DECISIONS: Record<JoinRuleOutcome["action"], JoinRequestDecision> = {
  approve: "auto_approved",
  reject: "auto_rejected",
  manual: "manual",
};

export interface JoinRequestIntakeOptions {
  /** 没有回答不等于答错（对账没取到、被邀请进群没人问）：此时不按规则自动拒绝。 */
  answerMayBeMissing?: boolean;
}

/**
 * 处理一条已入队的申请：先按黑名单与群规则自动决策，再按需推送给审核员。
 *
 * 实时事件与对账补进来的申请共用这一段，同样的回答得到同样的处理。
 */
export async function processJoinRequest(
  joinApproval: JoinApprovalService | undefined,
  notifications: NotificationService | undefined,
  push: Omit<JoinRequestPush, "decision">,
  options: JoinRequestIntakeOptions = {},
): Promise<JoinRuleOutcome["action"]> {
  const { groupId, requestId } = push;
  const outcome = await joinApproval?.applyJoinRules(groupId, requestId, {
    answerUnknown: options.answerMayBeMissing === true && push.reason.length === 0,
  });
  const action = outcome?.action ?? "manual";
  // 需要人工处理的一定推送；自动处理的结果只在 notifyAutoApproved 开启时通知
  if (!outcome || outcome.notify) {
    try {
      await notifications?.notifyJoinRequest({
        ...push,
        decision: DECISIONS[action],
      });
    } catch (error) {
      log.warn("join request notification failed", {
        groupId,
        requestId,
        error: formatError(error),
      });
    }
  }
  return action;
}
