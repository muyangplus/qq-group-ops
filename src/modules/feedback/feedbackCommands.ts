import {
  cardFromText,
  formatError,
  normalize,
  type CardResult,
  type CommandResult,
} from "../../bot/commandKit.js";
import { resolveGroupScope } from "../../bot/groupScope.js";
import { runInBackground } from "../../kernel/backgroundTasks.js";
import { PermissionLevel } from "../../kernel/enums.js";
import type { FeedbackContext } from "./context.js";
import {
  FEEDBACK_KIND_LABELS,
  FEEDBACK_STATUS_LABELS,
  isQqNumber,
  type FeedbackDecision,
  type FeedbackKind,
  type FeedbackTicket,
} from "./feedback.js";
import {
  feedbackListCard,
  feedbackReceiptCard,
  feedbackTicketCard,
} from "./feedbackCards.js";
import type { FeedbackService } from "./feedbackService.js";

const TITLE = "举报和意见";

export const FEEDBACK_USAGE = [
  "提交（私信机器人）：",
  "  /举报 <QQ号> <经过>            举报某个人；不知道 QQ 号可以不写",
  "  /意见 <内容>                   给管理员提意见",
  "  /举报 <群号> <QQ号> <经过>      你在多个群时，把群号写在最前面",
  "  /report list                  我提交过的",
  "  /report withdraw <#编号>       撤回还没处理的",
].join("\n");

export const FEEDBACK_ADMIN_USAGE = [
  "本群群管理员：",
  "  /report on                    打开举报和意见箱（默认关闭）",
  "  /report off                   关闭",
  "  /report on <群号|#群短码>       私信里指定群（只管一个群时可省略）",
].join("\n");

const failure = (text: string): CardResult => ({
  ...cardFromText(TITLE, text),
  ok: false,
});

/** `/report`（举报）与 `/feedback`（意见）：提交只在私信里收。 */
export function handleFeedback(
  ctx: FeedbackContext,
  request: {
    kind: FeedbackKind;
    groupId: string | undefined;
    userId: string;
    args: readonly string[];
  },
): CommandResult {
  const service = ctx.feedback;
  if (!service) {
    return failure("举报和意见箱未启用。");
  }
  const { groupId, userId, args } = request;
  const action = normalize(args[0]);
  if ((action === "on" || action === "off") && args.length <= 2) {
    return switchBox(ctx, service, {
      groupId,
      userId,
      enabled: action === "on",
      args: args.slice(1),
    });
  }
  if (groupId !== undefined) {
    return failure("举报和意见请私信机器人提交，不要发在群里。");
  }
  if (args.length === 0) {
    return usageCard();
  }
  if ((action === "list" || action === "我的") && args.length === 1) {
    const rich = feedbackListCard(
      service.submittedBy(userId).slice(0, 5),
      FEEDBACK_USAGE,
    );
    return { ok: true, text: rich.text, rich };
  }
  if (
    (action === "withdraw" || action === "撤回") &&
    args.length === 2 &&
    args[1]!.startsWith("#")
  ) {
    return withdrawTicket(service, userId, args[1]!.slice(1));
  }
  return submit(ctx, service, { kind: request.kind, userId, args });
}

function usageCard(): CardResult {
  return cardFromText(TITLE, `${FEEDBACK_USAGE}\n\n${FEEDBACK_ADMIN_USAGE}`);
}

function submit(
  ctx: FeedbackContext,
  service: FeedbackService,
  input: { kind: FeedbackKind; userId: string; args: readonly string[] },
): CardResult {
  const { kind, userId } = input;
  let { args } = input;
  const named = ctx.helpers.resolveTargetGroupId(undefined, args[0]);
  if (named !== undefined) {
    args = args.slice(1);
  }
  const target = named ?? service.guessGroup(userId);
  if (target === undefined) {
    return failure(
      "没认出你在哪个群，或者你的群没有开举报和意见箱。\n" +
        `请把群号写在最前面再发一次：/${FEEDBACK_KIND_LABELS[kind]} <群号> …`,
    );
  }
  const targetQq =
    kind === "report" && isQqNumber(args[0]) ? args[0] : undefined;
  try {
    const ticket = service.submit({
      groupId: target,
      userId,
      kind,
      targetQq,
      content: args.slice(targetQq === undefined ? 0 : 1).join(" "),
    });
    runInBackground(`feedback-notify:${ticket.code}`, () =>
      service.notifyReviewers(ticket),
    );
    const rich = feedbackReceiptCard(ticket, ctx.helpers.displayGroup(target));
    return { ok: true, text: rich.text, rich };
  } catch (error) {
    return failure(`${formatError(error)}\n\n${FEEDBACK_USAGE}`);
  }
}

function switchBox(
  ctx: FeedbackContext,
  service: FeedbackService,
  input: {
    groupId: string | undefined;
    userId: string;
    enabled: boolean;
    args: readonly string[];
  },
): CardResult {
  const { groupId, userId, enabled, args } = input;
  const command = enabled ? "/report on" : "/report off";
  const scope = resolveGroupScope(ctx.helpers, {
    groupId,
    userId,
    args,
    level: PermissionLevel.GroupAdmin,
    title: TITLE,
    command,
  });
  if (scope.kind === "card") {
    return scope.card;
  }
  const target =
    scope.kind === "group"
      ? scope.groupId
      : ctx.helpers.resolveTargetGroupId(groupId, args[0]);
  if (
    target === undefined ||
    !ctx.permissions.meetsInGroup(userId, target, PermissionLevel.GroupAdmin)
  ) {
    return failure("权限不足：举报和意见箱由本群群管理员开关。");
  }
  service.setEnabled(target, enabled, userId);
  const label = ctx.helpers.displayGroup(target);
  return cardFromText(
    TITLE,
    enabled
      ? `已为 ${label} 打开。成员私信机器人发「/举报」或「/意见」就能提交，` +
          "订阅了「处罚与申诉」通知的审核员会收到提醒。机器人不会自己在群里宣布，请告诉大家。"
      : `已为 ${label} 关闭，不再收新的；已经收到的还能处理。`,
  );
}

/** 审核员看一条；看不到的和不存在的回同一句话。 */
export function viewTicket(
  ctx: FeedbackContext,
  service: FeedbackService,
  userId: string,
  code: string | undefined,
): CardResult {
  const ticket = service.findFor(userId, code);
  return ticket ? ticketCard(ctx, service, userId, ticket) : failure(NOT_FOUND);
}

export function decideTicket(
  ctx: FeedbackContext,
  service: FeedbackService,
  userId: string,
  code: string | undefined,
  decision: FeedbackDecision,
): CardResult {
  const ticket = service.findFor(userId, code);
  if (!ticket) {
    return failure(NOT_FOUND);
  }
  try {
    const decided = service.decide(ticket, userId, decision);
    runInBackground(`feedback-handled:${decided.code}`, () =>
      service.notifySubmitter(decided),
    );
    return ticketCard(
      ctx,
      service,
      userId,
      decided,
      `已标记为「${FEEDBACK_STATUS_LABELS[decision]}」`,
    );
  } catch (error) {
    return failure(formatError(error));
  }
}

export function withdrawTicket(
  service: FeedbackService,
  userId: string,
  code: string | undefined,
): CardResult {
  return service.withdraw(code, userId)
    ? cardFromText(TITLE, "已撤回，内容已经删掉。")
    : failure("撤回不了：已经处理完了，或者之前就撤回了。");
}

const NOT_FOUND = "没有这一条：可能已经撤回，或者你没有权限看。";

function ticketCard(
  ctx: FeedbackContext,
  service: FeedbackService,
  userId: string,
  ticket: FeedbackTicket,
  notice?: string,
): CardResult {
  const rich = feedbackTicketCard(ticket, {
    groupLabel: ctx.helpers.displayGroup(ticket.groupId),
    submitter: service.canSeeSubmitter(ticket, userId)
      ? ctx.helpers.displayUser(ticket.userId)
      : undefined,
    notice,
  });
  return { ok: true, text: rich.text, rich };
}
