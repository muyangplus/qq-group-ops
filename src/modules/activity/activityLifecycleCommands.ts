import { runInBackground } from "../../kernel/backgroundTasks.js";
import { PermissionLevel } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import { escapeCardText, renderCard } from "../../bot/cardTemplate.js";
import {
  formatError,
  viewButton,
  type CardResult,
  type CommandResult,
} from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { Activity } from "./activity.js";
import {
  isEnabled,
  withManagedActivity,
  type ActivityRequest,
  type EnabledContext,
} from "./activityAccess.js";
import {
  notifyActivityCancelled,
  notifyPromoted,
  participantIds,
  mentionEveryoneForActivity,
  pushNewActivity,
  sendMemberCardToGroups,
  type EveryoneMentionReport,
  type GroupDelivery,
} from "./activityBroadcasts.js";
import { activityManageNotice, configCardOf } from "./activityCardCommands.js";
import { code as codeOf } from "./activityCards.js";
import { formatGroupList } from "./activityFormat.js";
import { activityDeniedCard, activityNoticeCard, cardResult } from "./activityReplies.js";
import type { ActivityContext } from "./context.js";

/** 活动的生命周期操作：创建、发布、关闭、取消、重发卡片、释放名额。 */

const log = getLogger("admin-commands");

const STATUS_DENIED = "只有群管理员或活动发布者可以操作活动。";

/** `/activity create <标题>`；私信里要先写群号。成功后直接返回配置卡。 */
export function handleActivityCreate(
  ctx: EnabledContext,
  groupId: string | undefined,
  userId: string,
  args: readonly string[],
): CommandResult {
  let targetGroupId = groupId;
  let titleParts = args;
  if (!targetGroupId && args.length > 1) {
    targetGroupId = ctx.helpers.resolveTargetGroupId(undefined, args[0]);
    titleParts = args.slice(1);
  }
  if (!targetGroupId) {
    return {
      ok: false,
      text: "用法：群内 /activity create <标题>；私信 /activity create <群号|#群短码> <标题>",
    };
  }
  if (
    !ctx.permissions.meetsInGroup(userId, targetGroupId, PermissionLevel.GroupAdmin)
  ) {
    return { ok: false, text: "权限不足：发布活动需要群管理员或以上权限。" };
  }
  const title = titleParts.join(" ").trim();
  if (title.length === 0) {
    return { ok: false, text: "请提供活动标题：/activity create <标题>" };
  }
  try {
    const activity = ctx.activity.createActivity({
      groupId: targetGroupId,
      title,
      createdBy: userId,
      groupNumber: ctx.identityMap?.getGroupNumber(targetGroupId) ?? "",
    });
    return cardResult(configCardOf(ctx, activity, userId));
  } catch (error) {
    return { ok: false, text: `创建失败：${formatError(error)}` };
  }
}

/**
 * `/activity copy <#短码> [新标题]` 与管理卡「复制」：复制成新草稿，返回它的配置卡。
 *
 * 等于在归属群新建一个活动，所以要那个群的群管理员；只是原活动的发布者还不够。
 */
export function copyActivity(
  ctx: EnabledContext,
  request: ActivityRequest,
  title = "",
): CardResult {
  const denied = "复制活动需要群管理员或以上权限。";
  return withManagedActivity(ctx, request, denied, (source) => {
    const { userId } = request;
    if (!ctx.permissions.meetsInGroup(userId, source.groupId, PermissionLevel.GroupAdmin)) {
      return activityDeniedCard(denied);
    }
    const copy = ctx.activity.copyActivity(source.activityId, {
      createdBy: userId,
      title: title.trim() || undefined,
    });
    log.info("activity copied", {
      from: source.activityId,
      activityId: copy.activityId,
      by: userId,
    });
    return cardResult(configCardOf(ctx, copy, userId));
  });
}

/** 往各绑定群发卡片的结果；`mentions` 只在活动开了「提醒@全体」时有。 */
export interface ActivityAnnouncement extends GroupDelivery {
  mentions?: EveryoneMentionReport | undefined;
}

/** 已开放的活动对群里发消息：卡片发到所有绑定群，再按设置 @全体（指令与后台共用）。 */
async function announceOpenActivity(
  ctx: EnabledContext,
  opened: Activity,
  operatorId: string,
): Promise<ActivityAnnouncement> {
  // 没有发送通道 = 所有绑定群都没发出去
  const delivery = (await sendMemberCardToGroups(
    ctx,
    opened,
    operatorId,
    "publish",
  )) ?? { sent: [], failed: ctx.activity.listBoundGroups(opened.activityId) };
  const mentions = opened.mentionAll
    ? await mentionEveryoneForActivity(ctx, opened, operatorId, delivery.sent)
    : undefined;
  return { ...delivery, mentions };
}

/**
 * 管理后台「开放报名」选了发卡片时调用：群里收到的与指令一致，结果回给页面。
 *
 * 给订阅者的私信可能有很多条，不让页面等它发完。
 */
export async function announceActivityFromAdmin(
  ctx: ActivityContext,
  activityId: string,
  operatorId: string,
): Promise<ActivityAnnouncement | undefined> {
  if (!isEnabled(ctx)) {
    return undefined;
  }
  const opened = ctx.activity.getActivity(activityId);
  const announcement = await announceOpenActivity(ctx, opened, operatorId);
  runInBackground("activity-publish-notify", () => pushNewActivity(ctx, opened));
  return announcement;
}

/** 发布：开放报名 → 卡片发到所有绑定群 → 私信操作者回执 → 私信订阅者。 */
export async function publishActivity(
  ctx: EnabledContext,
  request: ActivityRequest,
): Promise<CardResult> {
  return withManagedActivity(
    ctx,
    request,
    "发布活动需要群管理员或活动发布者权限。",
    async (activity) => {
      const { userId } = request;
      const { activityId } = activity;
      const opened = ctx.activity.openActivity(activityId);
      const { sent, failed, mentions } = await announceOpenActivity(
        ctx,
        opened,
        userId,
      );
      const published = sent.length > 0 && failed.length === 0;
      await ctx.helpers
        .cardSender()
        ?.sendToUser(
          userId,
          publishReceiptCard(ctx, opened, { sent, failed }, mentions),
        )
        .catch(() => undefined);
      log.info("activity published", {
        activityId,
        groupId: opened.groupId,
        by: userId,
        published,
      });
      await pushNewActivity(ctx, opened);
      return activityNoticeCard(
        ctx,
        request,
        published
          ? `**结果**：活动已开放报名，活动卡片已发送到 ${sent.length} 个绑定群。`
          : `**结果**：活动已开放报名，卡片发送结果：成功 ${sent.length} 个 / 失败 ${failed.length} 个。`,
      );
    },
  );
}

/** 操作者私信回执：各群发送结果 + @全体 的结果 + 重发 / 关停入口。 */
function publishReceiptCard(
  ctx: EnabledContext,
  activity: Activity,
  { sent, failed }: GroupDelivery,
  mentions: EveryoneMentionReport | undefined,
): RichMessage {
  const code = codeOf(activity);
  const groupList = (groupIds: readonly string[]): string =>
    formatGroupList(groupIds, (id) => ctx.helpers.displayGroup(id)) || "（无）";
  return renderCard({
    title: `活动已发布 ${code}`,
    lines: [
      `**活动**：${escapeCardText(activity.title)}`,
      `**绑定群**：${sent.length + failed.length} 个`,
      `**成功**：${groupList(sent)}`,
      `**失败**：${groupList(failed)}`,
      "",
      ...mentionLines(ctx, mentions),
    ],
    rows: [
      [
        viewButton("resend", "重发卡片", "activity", "resend", code),
        viewButton("close", "关闭报名", "activity", "status", code, "close"),
      ],
      [viewButton("info", "查看详情", "activity", "info", code)],
    ],
  });
}

function mentionLines(
  ctx: EnabledContext,
  mentions: EveryoneMentionReport | undefined,
): string[] {
  if (!mentions) {
    return ["这次没有 @全体成员；如需通知全群，请手动 @ 一条。"];
  }
  const { mentioned, missed } = mentions;
  const name = (groupId: string): string => ctx.helpers.displayGroup(groupId);
  return [
    ...(mentioned.length > 0
      ? [`**已发 @全体**：${formatGroupList(mentioned, name)}`]
      : []),
    ...missed.map(
      ({ groupId, reason }) =>
        `**没有 @全体**：${name(groupId)}（${escapeCardText(reason)}）`,
    ),
    ...(missed.length > 0 ? ["没提醒到的群，请手动 @ 一条。"] : []),
  ];
}

/** `/activity close` 与管理卡「关闭报名」。 */
export function closeActivity(
  ctx: EnabledContext,
  request: ActivityRequest,
): CardResult {
  return withManagedActivity(ctx, request, STATUS_DENIED, ({ activityId }) => {
    ctx.activity.closeActivity(activityId);
    return activityManageNotice(ctx, request, activityId, {
      ok: true,
      text: "**结果**：已关闭报名（不再接受新的报名）。",
    });
  });
}

/** `/activity cancel` 与「取消活动」按钮：私信所有已报名与候补同学。 */
export async function cancelActivity(
  ctx: EnabledContext,
  request: ActivityRequest,
): Promise<CardResult> {
  return withManagedActivity(
    ctx,
    request,
    STATUS_DENIED,
    async ({ activityId }) => {
      const cancelled = ctx.activity.cancelActivity(activityId);
      await notifyActivityCancelled(ctx, cancelled);
      const notified =
        ctx.activity.listRegistrations(activityId).length +
        ctx.activity.listWaitlist(activityId).length;
      return activityNoticeCard(
        ctx,
        request,
        `**结果**：已取消活动 ${codeOf(cancelled)}，已私信通知 ${notified} 位同学。`,
      );
    },
  );
}

/**
 * 管理后台「取消活动」选了通知时调用：私信与指令一致，返回要通知的人数。
 *
 * 人多时要发很久，不让页面等它发完；没有通知服务时返回 undefined。
 */
export function notifyCancelledFromAdmin(
  ctx: ActivityContext,
  activityId: string,
): number | undefined {
  if (!isEnabled(ctx) || !ctx.activityNotifications) {
    return undefined;
  }
  const cancelled = ctx.activity.getActivity(activityId);
  runInBackground("activity-cancel-notify", () =>
    notifyActivityCancelled(ctx, cancelled),
  );
  return participantIds(ctx, cancelled).length;
}

/** `cb:activity:resend:<短码>`：把成员卡重发到所有绑定群（例如原来那条被刷屏冲走）。 */
export async function resendActivityCard(
  ctx: EnabledContext,
  request: ActivityRequest,
): Promise<CardResult> {
  return withManagedActivity(
    ctx,
    request,
    "重发卡片需要群管理员或活动发布者权限。",
    async (activity) => {
      const delivery = await sendMemberCardToGroups(
        ctx,
        activity,
        request.userId,
        "resend",
      );
      if (!delivery) {
        return activityNoticeCard(
          ctx,
          request,
          "**结果**：发送通道未启用，无法重发卡片。",
        );
      }
      const { sent, failed } = delivery;
      const failedList = formatGroupList(failed, (id) => ctx.helpers.displayGroup(id));
      return activityNoticeCard(
        ctx,
        request,
        `**结果**：已重发活动卡片（成功 ${sent.length} 个 / 失败 ${failed.length} 个）${
          failed.length > 0 ? `：失败群 ${failedList}` : "。"
        }`,
      );
    },
  );
}

/**
 * `cb:activity:release:<短码>`：释放一个冻结名额（手动递补模式）。
 *
 * 有候补 → 递补第一位并私信本人；没有候补 → 名额放回公开池。
 */
export async function releaseSlot(
  ctx: EnabledContext,
  request: ActivityRequest,
): Promise<CardResult> {
  return withManagedActivity(
    ctx,
    request,
    "释放名额需要群管理员或活动发布者权限。",
    async (activity) => {
      const { activityId, capacity } = activity;
      const notice = (ok: boolean, text: string): CardResult =>
        activityManageNotice(ctx, request, activityId, { ok, text });
      const released = ctx.activity.releaseHeldSlot(activityId);
      if (!released) {
        return notice(false, "**结果**：没有待释放的名额（可能已经被释放）。");
      }
      log.info("activity held slot released", {
        activityId,
        released: released.released,
        operator: request.userId,
        promoted: released.promoted?.userId,
      });
      if (!released.promoted) {
        return notice(
          true,
          "**结果**：已释放名额，当前没有候补，名额放回公开池（先到先得）。",
        );
      }
      await notifyPromoted(ctx, activity, released.promoted);
      const total = ctx.activity.listRegistrations(activityId).length;
      return notice(
        true,
        `**结果**：已释放名额并递补候补第一位（当前 ${total}${
          capacity ? ` / ${capacity}` : ""
        }），已私信通知本人。`,
      );
    },
  );
}
