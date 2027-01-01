import type {
  CallbackDefinition,
  CallbackRequest,
} from "../../bot/botModule.js";
import type { CardResult } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { FeedbackContext } from "./context.js";
import { FEEDBACK_NAMESPACE } from "./feedbackCards.js";
import {
  decideTicket,
  viewTicket,
  withdrawTicket,
} from "./feedbackCommands.js";

/**
 * 举报和意见的按钮（`cb:feedback:view|done|dismiss|withdraw:<编号>`）。
 *
 * 卡片只发在私信里；按钮数据可以伪造，群里来的一律不理，免得内容露在群里。
 */
export async function renderFeedbackCallback(
  ctx: FeedbackContext,
  request: Pick<CallbackRequest, "action" | "args" | "groupId" | "userId">,
): Promise<RichMessage | undefined> {
  return request.groupId === undefined
    ? cardFor(ctx, request)?.rich
    : undefined;
}

function cardFor(
  ctx: FeedbackContext,
  { action, args, userId }: Pick<CallbackRequest, "action" | "args" | "userId">,
): CardResult | undefined {
  const service = ctx.feedback;
  if (!service) {
    return undefined;
  }
  const [code] = args;
  switch (action) {
    case "view":
      return viewTicket(ctx, service, userId, code);
    case "done":
      return decideTicket(ctx, service, userId, code, "done");
    case "dismiss":
      return decideTicket(ctx, service, userId, code, "dismissed");
    case "withdraw":
      return withdrawTicket(service, userId, code);
    default:
      return undefined;
  }
}

export const feedbackCallbacks = (
  ctx: FeedbackContext,
): CallbackDefinition[] => [
  {
    namespace: FEEDBACK_NAMESPACE,
    health: "feedback",
    manualCommand: (action, [code = ""]) =>
      action === "withdraw" ? `/report withdraw #${code}` : undefined,
    render: (request) => renderFeedbackCallback(ctx, request),
  },
];
