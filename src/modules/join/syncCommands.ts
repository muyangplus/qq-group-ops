import { escapeCardText } from "../../bot/cardTemplate.js";
import { resolveGroupScope } from "../../bot/groupScope.js";
import {
  cardFromText,
  type CardResult,
  type CommandResult,
  formatError,
} from "../../bot/commandKit.js";
import { PermissionLevel } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import type { JoinContext } from "./context.js";
import type { JoinRequest } from "./joinAudit.js";
import {
  canView,
  failureCard,
  helpButton,
  operatorLines,
  pendingPageButton,
} from "./reviewSupport.js";

/** `/sync` 与「同步」按钮：拉取官方待审批申请并推送给审核员。 */

const log = getLogger("admin-commands");

/** 结果卡最多列出的申请条数。 */
const PREVIEW_LIMIT = 5;

export async function handleSync(
  ctx: JoinContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  const scope = resolveGroupScope(ctx.helpers, {
    groupId,
    userId,
    args: parts.slice(1),
    level: PermissionLevel.Moderator,
    title: "同步官方申请",
    command: "/sync",
    intro: () => "请选择要同步的群：",
  });
  if (scope.kind === "card") {
    return scope.card;
  }
  const targetGroupId =
    scope.kind === "group"
      ? scope.groupId
      : ctx.helpers.resolveTargetGroupId(groupId, parts[1]);
  if (!targetGroupId) {
    return failureCard(
      "同步官方申请",
      [
        "该指令需要在群内使用，或在私信中提供群号 / #群短码。",
        "用法：/sync [#群短码|群号]",
      ],
      [helpButton()],
    );
  }
  return syncCard(ctx, targetGroupId, userId, groupId);
}

export async function syncCard(
  ctx: JoinContext,
  targetGroupId: string,
  userId: string,
  replyGroupId?: string,
): Promise<CardResult> {
  const back = pendingPageButton("pending", "查看待审批", targetGroupId, 1);
  if (!canView(ctx, userId, targetGroupId)) {
    return failureCard("权限不足", ["需要审核员或以上权限。"], [back]);
  }
  let pending: JoinRequest[];
  try {
    pending = await ctx.joinSync.syncGroup(targetGroupId);
  } catch (error) {
    log.warn("join sync failed", {
      groupId: targetGroupId,
      error: formatError(error),
    });
    return failureCard(
      "同步失败",
      [...operatorLines(ctx, replyGroupId, userId), formatError(error)],
      [back],
    );
  }
  await notifyPending(ctx, targetGroupId, pending);
  const lines = [
    ...operatorLines(ctx, replyGroupId, userId),
    `**群**：${ctx.helpers.displayGroup(targetGroupId)}`,
    `**结果**：已同步官方待审批申请，当前待审批 ${pending.length} 条`,
    ...pending
      .slice(0, PREVIEW_LIMIT)
      .map((request) => previewLine(ctx, request)),
    ...(pending.length > PREVIEW_LIMIT
      ? [`（仅显示前 ${PREVIEW_LIMIT} 条，点下方按钮查看全部）`]
      : []),
  ];
  return cardFromText("同步结果", lines.join("\n"), { rows: [[back]] });
}

function previewLine(ctx: JoinContext, request: JoinRequest): string {
  const code = escapeCardText(ctx.helpers.displayRequest(request.requestId));
  const applicant = escapeCardText(ctx.helpers.displayUser(request.userId));
  const reason = request.reason
    ? escapeCardText(` 理由：${request.reason}`)
    : "";
  return `- ${code} 用户：${applicant}${reason}`;
}

/** 逐条推送给审核员（通知模块自己去重）；单条失败只记日志。 */
async function notifyPending(
  ctx: JoinContext,
  groupId: string,
  requests: readonly JoinRequest[],
): Promise<void> {
  for (const { requestId, userId, reason } of requests) {
    try {
      await ctx.notifications?.notifyJoinRequest({
        groupId,
        requestId,
        userId,
        reason,
      });
    } catch (error) {
      log.warn("notify pending join request failed", {
        groupId,
        requestId,
        error: formatError(error),
      });
    }
  }
}
