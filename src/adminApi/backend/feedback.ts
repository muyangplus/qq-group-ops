import { runInBackground } from "../../kernel/backgroundTasks.js";
import type { FeedbackTicket } from "../../modules/feedback/feedback.js";
import type { FeedbackService } from "../../modules/feedback/feedbackService.js";
import type {
  AdminApiFeedbackItem,
  AdminApiFeedbackReaders,
  AdminApiFeedbackWriters,
} from "../contract/index.js";
import { conflict, notFound } from "../errors.js";
import { orBadRequest, requireService, type AdminApiBackendContext } from "./context.js";

export function createFeedbackBackend(
  ctx: AdminApiBackendContext,
): AdminApiFeedbackReaders & AdminApiFeedbackWriters {
  const { deps, entities, requireGroupAdmin } = ctx;

  const requireFeedback = (): FeedbackService =>
    requireService(
      deps.feedback,
      "举报和意见箱未装配（只读巡检模式 / 缺少数据库）。",
    );

  const itemOf = (
    ticket: FeedbackTicket,
    showSubmitter: boolean,
  ): AdminApiFeedbackItem => ({
    code: `#${ticket.code}`,
    groupId: ticket.groupId,
    group: entities.group(ticket.groupId),
    kind: ticket.kind,
    content: ticket.content,
    ...(ticket.targetQq === ""
      ? {}
      : {
          targetQq: ticket.targetQq,
          target:
            ticket.targetUserId === undefined
              ? undefined
              : entities.user(ticket.targetUserId),
        }),
    submitter: showSubmitter ? entities.user(ticket.userId) : undefined,
    status: ticket.status,
    handler: ticket.handlerId ? entities.user(ticket.handlerId) : undefined,
    note: ticket.note,
    createdAt: ticket.createdAt.toISOString(),
    handledAt: ticket.handledAt?.toISOString(),
  });

  return {
    feedback: async ({ group, status, viewerId }) => {
      const service = requireFeedback();
      const all =
        viewerId === undefined
          ? service.list(group)
          : service.listFor(viewerId, group);
      return {
        items: all
          .filter((ticket) => status === undefined || ticket.status === status)
          .map((ticket) =>
            itemOf(
              ticket,
              viewerId === undefined || service.canSeeSubmitter(ticket, viewerId),
            ),
          ),
        pendingCount: all.filter((ticket) => ticket.status === "pending").length,
        enabledGroups: service.listEnabledGroups(),
      };
    },

    decideFeedback: async ({ code, decision, note, actorId }) => {
      const service = requireFeedback();
      const ticket = service.findFor(actorId, code);
      if (!ticket) {
        // 没权限和针对本人的也走这里：不透露这一条存在
        throw notFound("没有这一条：可能已经撤回，或者你没有权限看。");
      }
      if (ticket.status !== "pending") {
        throw conflict("这一条已经处理过了。");
      }
      const decided = orBadRequest(() =>
        service.decide(ticket, actorId, decision, note),
      );
      runInBackground(`feedback-handled:${decided.code}`, () =>
        service.notifySubmitter(decided),
      );
      return {
        ok: true,
        message:
          decision === "done"
            ? "已标记为已处理，正在私信告诉提交人。"
            : "已标记为不处理，正在私信告诉提交人已经看过了。",
        feedback: itemOf(decided, service.canSeeSubmitter(decided, actorId)),
      };
    },

    setFeedbackBox: async ({ groupId, enabled, actorId }) => {
      const service = requireFeedback();
      requireGroupAdmin(actorId, groupId, "开关举报和意见箱");
      service.setEnabled(groupId, enabled, actorId);
      return {
        ok: true,
        message: enabled
          ? "已打开。机器人不会自己在群里宣布，请告诉大家怎么提交。"
          : "已关闭，不再收新的；已经收到的还能处理。",
        enabled,
      };
    },
  };
}
