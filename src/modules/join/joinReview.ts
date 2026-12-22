import { JoinRequestStatus } from "../../kernel/enums.js";
import { EXPIRY_ACTOR_ID, type JoinRequest } from "./joinAudit.js";

/** 黑名单自动拒绝的审核人标记（审计里可区分于规则引擎）。 */
export const BLACKLIST_ACTOR = "bot:blacklist";

/** 入群规则自动处理的审核人标记。 */
export const RULES_ACTOR = "bot:auto";

/** 处理人的展示名：系统标记写成人话，其余交给 `displayUser`。 */
export function reviewerLabel(
  reviewerId: string,
  displayUser: (userId: string) => string,
): string {
  switch (reviewerId) {
    case EXPIRY_ACTOR_ID:
      return "系统（自动过期）";
    case RULES_ACTOR:
      return "机器人（按入群规则自动处理）";
    case BLACKLIST_ACTOR:
      return "机器人（按黑名单自动处理）";
    default:
      return displayUser(reviewerId);
  }
}

/** 这条申请已经怎么结束了；还在待审批时返回 `undefined`。 */
export function describeOutcome(
  request: JoinRequest,
  displayUser: (userId: string) => string,
): string | undefined {
  const by = request.reviewerId
    ? `，处理人：${reviewerLabel(request.reviewerId, displayUser)}`
    : "";
  switch (request.status) {
    case JoinRequestStatus.Approved:
      return `这条申请已经通过了${by}。`;
    case JoinRequestStatus.Rejected:
      return `这条申请已经拒绝了${by}。`;
    case JoinRequestStatus.Expired:
      return "这条申请已经失效（超过有效期，或已在 QQ 那边处理），不能再审批。";
    default:
      return undefined;
  }
}
