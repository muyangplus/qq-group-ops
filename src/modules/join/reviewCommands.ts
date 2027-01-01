import { escapeCardText, renderCard } from "../../bot/cardTemplate.js";
import { resolveGroupScope } from "../../bot/groupScope.js";
import {
  type CardResult,
  type CommandResult,
  viewButton,
} from "../../bot/commandKit.js";
import { PermissionLevel } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import type { JoinContext } from "./context.js";
import { DEFAULT_REJECT_REASON } from "./joinRequestCard.js";
import { pendingCard } from "./pendingCard.js";
import {
  canReview,
  failureCard,
  operatorLines,
  pendingPageButton,
  plainFailure,
  resolveReviewTarget,
  type ReviewTarget,
  runReview,
} from "./reviewSupport.js";

export { syncCard } from "./syncCommands.js";

/** 入群申请审批：`/pending`、`/approve`、`/reject` 与「通过」按钮。 */

const log = getLogger("admin-commands");

const APPROVE_USAGE =
  "用法：\n" +
  "  /approve <#申请短码>   群内 / 私信都可以（短码已定位该申请所属群）";

const REJECT_USAGE =
  "用法：\n" +
  "  /reject <#申请短码> [原因]   群内 / 私信都可以（短码已定位该申请所属群）\n" +
  `  不填原因时按入群规则说明缺少的内容；无法判断时使用「${DEFAULT_REJECT_REASON}」`;

export function handlePending(
  ctx: JoinContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): CommandResult {
  const countOf = (target: string): number =>
    ctx.joinAudit.pending(target).length;
  const scope = resolveGroupScope(ctx.helpers, {
    groupId,
    userId,
    args: parts.slice(1),
    level: PermissionLevel.Moderator,
    title: "待审批入群申请",
    command: "/pending",
    intro: (groups) =>
      `**待审批**：共 ${groups.reduce((sum, id) => sum + countOf(id), 0)} 条`,
    summary: (target) => `${countOf(target)} 条`,
    weight: countOf,
  });
  if (scope.kind === "card") {
    return scope.card;
  }
  return pendingCard(
    ctx,
    scope.kind === "group" ? scope.groupId : groupId,
    userId,
    parts,
  );
}

export function handleApprove(
  ctx: JoinContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  return handleReview(ctx, groupId, userId, parts[1], {
    usage: APPROVE_USAGE,
    done: "已通过入群申请",
    run: (target) =>
      ctx.joinApproval.approve(target.groupId, target.requestId, userId),
  });
}

export function handleReject(
  ctx: JoinContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  // 卡片「拒绝」按钮发的是不带理由的同一条指令，所以默认文案两处一致
  const written = parts.slice(2).join(" ").trim() || DEFAULT_REJECT_REASON;
  const reasonFor = ({ requestId }: ReviewTarget): string =>
    written === DEFAULT_REJECT_REASON
      ? ctx.joinApproval.suggestRejectReason(requestId) || written
      : written;
  return handleReview(ctx, groupId, userId, parts[1], {
    usage: REJECT_USAGE,
    done: "已拒绝入群申请",
    note: (target) => `理由：${escapeCardText(reasonFor(target))}`,
    run: (target) =>
      ctx.joinApproval.reject(
        target.groupId,
        target.requestId,
        userId,
        reasonFor(target),
      ),
  });
}

interface ReviewCommand {
  usage: string;
  /** 成功文案（后接申请短码）。 */
  done: string;
  /** 成功后补充的一行（例如实际发给申请人的理由）。 */
  note?(target: ReviewTarget): string;
  run(target: ReviewTarget): Promise<unknown>;
}

/** `/approve` 与 `/reject` 的共同流程：定位申请 → 校验权限 → 审批 → 结果卡。 */
async function handleReview(
  ctx: JoinContext,
  groupId: string | undefined,
  userId: string,
  rawRequestId: string | undefined,
  command: ReviewCommand,
): Promise<CommandResult> {
  const target = resolveReviewTarget(ctx, groupId, rawRequestId);
  if (!target) {
    return plainFailure(command.usage);
  }
  if (!canReview(ctx, userId, target.groupId)) {
    return plainFailure("权限不足：需要群管理员或以上权限。");
  }
  const failure = await runReview(ctx, target, () => command.run(target));
  if (failure) {
    return plainFailure(failure.text);
  }
  log.info("join request reviewed by command", {
    requestId: target.requestId,
    userId,
    result: command.done,
  });
  const card = renderCard({
    title: "审批结果",
    lines: [
      ...operatorLines(ctx, groupId, userId),
      `${command.done} ${ctx.helpers.displayRequest(target.requestId)}。`,
      ...(command.note ? [command.note(target)] : []),
    ],
    rows: [
      [
        pendingPageButton("back", "返回待审批", target.groupId, 1),
        viewButton("audit", "查看审计", "audit", "page", target.groupId, 20, 1),
      ],
    ],
  });
  return { ok: true, text: card.text, rich: card };
}

/** 「通过」按钮：成功后回一张刷新过的待审批列表。 */
export async function approveCard(
  ctx: JoinContext,
  targetGroupId: string,
  requestId: string,
  userId: string,
  page = 1,
  replyGroupId?: string,
): Promise<CardResult> {
  const back = pendingPageButton("back", "返回待审批", targetGroupId, page);
  if (!canReview(ctx, userId, targetGroupId)) {
    return failureCard(
      "权限不足",
      ["通过入群申请需要群管理员或以上权限。"],
      [back],
    );
  }
  const failure = await runReview(
    ctx,
    { groupId: targetGroupId, requestId },
    () => ctx.joinApproval.approve(targetGroupId, requestId, userId),
  );
  if (failure) {
    return failureCard("审批失败", [failure.detail], [back]);
  }
  log.info("approved join request via callback", { requestId, userId });
  return pendingCard(
    ctx,
    undefined,
    userId,
    ["pending", targetGroupId, `+${page}`],
    `${ctx.helpers.mention(replyGroupId, userId)}已通过 ${ctx.helpers.displayRequest(requestId)}`,
  );
}
