import type { CardButton } from "../../bot/cardTemplate.js";
import { renderCard } from "../../bot/cardTemplate.js";
import {
  type CardResult,
  type CommandResult,
  formatError,
  viewButton,
} from "../../bot/commandKit.js";
import { PermissionLevel } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import type { JoinContext } from "./context.js";
import { describeOutcome } from "./joinReview.js";

/** 审批指令、审批回调与同步共用的小工具。 */

const log = getLogger("admin-commands");

/** 失败 / 拒绝类卡片（`ok: false`）。 */
export function failureCard(
  title: string,
  lines: readonly string[],
  row: readonly CardButton[],
): CardResult {
  const card = renderCard({ title, lines, rows: [row] });
  return { ok: false, text: card.text, rich: card };
}

export function helpButton(): CardButton {
  return viewButton("help", "指令帮助", "help", "home");
}

/** 回到某群的待审批列表。 */
export function pendingPageButton(
  id: string,
  label: string,
  groupId: string,
  page: number,
): CardButton {
  return viewButton(id, label, "pending", "page", groupId, page);
}

/** 查看待审批与同步：审核员及以上。 */
export function canView(
  ctx: JoinContext,
  userId: string,
  groupId: string,
): boolean {
  return ctx.permissions.meetsInGroup(
    userId,
    groupId,
    PermissionLevel.Moderator,
  );
}

/** 通过 / 拒绝申请：群管理员及以上。 */
export function canReview(
  ctx: JoinContext,
  userId: string,
  groupId: string,
): boolean {
  return ctx.permissions.meetsInGroup(
    userId,
    groupId,
    PermissionLevel.GroupAdmin,
  );
}

/** 群内回复时单独一行的 @操作人；私聊为空。 */
export function operatorLines(
  ctx: JoinContext,
  replyGroupId: string | undefined,
  userId: string,
): string[] {
  const operator = ctx.helpers.mention(replyGroupId, userId).trimEnd();
  return operator ? [operator] : [];
}

export interface ReviewTarget {
  groupId: string;
  requestId: string;
}

/**
 * 解析 `/approve`、`/reject` 的目标申请。
 *
 * 群内以当前群为准；私信里由短码反查申请所属的群，不需要再写群号。
 */
export function resolveReviewTarget(
  ctx: JoinContext,
  groupId: string | undefined,
  rawRequestId: string | undefined,
): ReviewTarget | undefined {
  const requestId = ctx.helpers.resolveRequestId(rawRequestId);
  if (!requestId) {
    return undefined;
  }
  const targetGroupId =
    groupId ||
    (ctx.joinAudit.has(requestId)
      ? ctx.joinAudit.get(requestId).groupId
      : undefined);
  return targetGroupId ? { groupId: targetGroupId, requestId } : undefined;
}

/** 审批失败：`text` 给指令回复，`detail` 给标题已写明「审批失败」的卡片。 */
export interface ReviewFailure {
  text: string;
  detail: string;
}

/**
 * 执行一次审批，成功返回 `undefined`。
 *
 * 官方提示「已被处理」时，`JoinApprovalService` 已把申请移出待审批，并换成给人看的说明。
 */
export async function runReview(
  ctx: JoinContext,
  target: ReviewTarget,
  review: () => Promise<unknown>,
): Promise<ReviewFailure | undefined> {
  const refuse = (detail: string): ReviewFailure => ({
    text: `审批失败：${detail}`,
    detail,
  });
  if (!ctx.joinAudit.has(target.requestId)) {
    return refuse("找不到这条申请：短码可能写错了，或记录已超过保留期。");
  }
  const request = ctx.joinAudit.get(target.requestId);
  if (request.groupId !== target.groupId) {
    const detail = "申请不属于该群。";
    return { text: detail, detail };
  }
  // 推送卡片会一直留在各审核员的私信里，点到已处理的申请时说清楚结果和处理人
  const settled = describeOutcome(request, ctx.helpers.displayUser);
  if (settled) {
    return refuse(settled);
  }
  try {
    await review();
    return undefined;
  } catch (error) {
    const detail = formatError(error);
    log.warn("join request review failed", {
      requestId: target.requestId,
      error: detail,
    });
    return refuse(detail);
  }
}

export function plainFailure(text: string): CommandResult {
  return { ok: false, text };
}
