import { PermissionLevel } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import { escapeCardText, renderCard, singleLine } from "../../bot/cardTemplate.js";
import { formatError } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { Activity, ActivityWaitlistEntry } from "./activity.js";
import type { EnabledContext } from "./activityAccess.js";
import {
  activityCardInput,
  activityCardService,
  activityGroupLabel,
  activityMemberCard,
} from "./activityCardCommands.js";
import { code as codeOf, formatCloseAt } from "./activityCards.js";
import { activityButton, formatStart, notifyCreatorButton } from "./activityCardsCore.js";
import type { ActivityNotificationService } from "./activityNotifications.js";
import { isFull } from "./activityRegistration.js";

/**
 * 活动状态变化后的对外消息：往绑定群发卡片、给订阅者 / 当事人发私信。
 *
 * 去重与每日封顶在 `ActivityNotificationService`；这里任何失败都只记日志，
 * 不影响已经生效的活动状态。通知服务没装配时跳过。
 */

const log = getLogger("admin-commands");

type ParticipantNotice = Parameters<
  ActivityNotificationService["notifyParticipants"]
>[0];

export interface GroupDelivery {
  sent: string[];
  failed: string[];
}

/** 把成员卡逐个发到**所有绑定群**（发布 / 重发）；没有发送通道时返回 undefined。 */
export async function sendMemberCardToGroups(
  ctx: EnabledContext,
  activity: Activity,
  operatorId: string,
  purpose: "publish" | "resend",
): Promise<GroupDelivery | undefined> {
  const sender = ctx.helpers.cardSender();
  if (!sender) {
    return undefined;
  }
  const { activityId } = activity;
  const card = activityMemberCard(ctx, activity, operatorId);
  const delivery: GroupDelivery = { sent: [], failed: [] };
  for (const groupId of ctx.activity.listBoundGroups(activityId)) {
    const result = await sender.sendToGroup(groupId, card);
    if (result.ok) {
      delivery.sent.push(groupId);
    } else {
      delivery.failed.push(groupId);
      log.warn(`activity ${purpose} failed for group`, {
        activityId,
        groupId,
        error: result.detail,
      });
    }
  }
  return delivery;
}

/** 发布时各群 @全体 的结果；没提醒到的带原因。 */
export interface EveryoneMentionReport {
  mentioned: string[];
  missed: Array<{ groupId: string; reason: string }>;
}

/**
 * 发布后在发到了卡片的群里各 @ 一次全体（活动开了「提醒@全体」才做）。
 *
 * 操作者要是**那个群**的群管理员：活动能绑到别的群，在自己群有权限不等于能打扰别的群。
 */
export async function mentionEveryoneForActivity(
  ctx: EnabledContext,
  activity: Activity,
  operatorId: string,
  groupIds: readonly string[],
): Promise<EveryoneMentionReport> {
  const report: EveryoneMentionReport = { mentioned: [], missed: [] };
  // 标题是别人填的，去掉尖括号免得拼出平台标签
  const title = singleLine(activity.title).replace(/[<>]/gu, "");
  for (const groupId of groupIds) {
    const result = ctx.permissions.meetsInGroup(
      operatorId,
      groupId,
      PermissionLevel.GroupAdmin,
    )
      ? await ctx.everyoneMention?.send(
          groupId,
          `活动「${title}」已开放报名，可点击上方卡片报名。`,
        )
      : { status: "skipped" as const, reason: "操作人不是该群的群管理员" };
    if (result?.status === "sent") {
      report.mentioned.push(groupId);
    } else {
      report.missed.push({ groupId, reason: result?.reason ?? "@全体 不可用" });
    }
  }
  return report;
}

/** 新活动：私信**所有绑定群**的订阅者。 */
export async function pushNewActivity(
  ctx: EnabledContext,
  activity: Activity,
): Promise<void> {
  const notifications = ctx.activityNotifications;
  if (!notifications) {
    return;
  }
  const { activityId } = activity;
  const card: RichMessage = activityMemberCard(ctx, activity, activity.createdBy);
  for (const groupId of ctx.activity.listBoundGroups(activityId)) {
    try {
      await notifications.publishNewActivity({ activityId, groupId, card });
    } catch (error) {
      log.warn("activity publish push failed", {
        activityId,
        groupId,
        error: formatError(error),
      });
    }
  }
}

/** 满员广播（§B4）：确实满员时往所有绑定群发一次「已满」卡，每个群只发一次。 */
export async function announceActivityFull(
  ctx: EnabledContext,
  activityId: string,
): Promise<void> {
  const notifications = ctx.activityNotifications;
  const activity = ctx.activity.getActivity(activityId);
  const groupIds = ctx.activity.listBoundGroups(activityId);
  if (
    !notifications ||
    groupIds.length === 0 ||
    !isFull(activity, ctx.activity.listRegistrations(activityId).length)
  ) {
    return;
  }
  try {
    const result = await notifications.notifyGroupsCard({
      activityId,
      groupIds,
      kind: "full",
      card: activityCardService(ctx).fullCard(
        activityCardInput(ctx, activity, activity.createdBy),
      ),
    });
    log.info("activity full broadcast finished", {
      activityId,
      groups: groupIds.length,
      sent: result.sent,
      skipped: result.skipped,
      failed: result.failed,
      available: result.available,
    });
  } catch (error) {
    log.warn("activity full broadcast failed", {
      activityId,
      error: formatError(error),
    });
  }
}

/** 「报名通知」开着时，把新报名（或新候补）私信给发起人；发起人自己报名不通知。 */
export async function notifyCreatorOfSignup(
  ctx: EnabledContext,
  activity: Activity,
  signup: { userId: string; name: string; result: string },
): Promise<void> {
  const notifications = ctx.activityNotifications;
  const { activityId, createdBy } = activity;
  if (!notifications || !activity.notifyCreator || signup.userId === createdBy) {
    return;
  }
  try {
    await notifications.notifyCreator({
      activityId,
      creatorId: createdBy,
      registrantId: signup.userId,
      card: renderCard({
        title: "有人报名",
        lines: [
          `**活动**：${escapeCardText(activity.title)}（${codeOf(activity)}）`,
          `**报名人**：${escapeCardText(signup.name)}`,
          `**结果**：${escapeCardText(signup.result)}`,
        ],
        rows: [
          [
            activityButton("manage", "管理活动", "manage", codeOf(activity)),
            notifyCreatorButton(activity),
          ],
        ],
      }),
    });
  } catch (error) {
    log.warn("activity signup notify failed", {
      activityId,
      error: formatError(error),
    });
  }
}

/** 递补成功：私信被递补者，**不往群里发**。 */
export async function notifyPromoted(
  ctx: EnabledContext,
  activity: Activity,
  entry: ActivityWaitlistEntry,
): Promise<void> {
  const total = ctx.activity.listRegistrations(activity.activityId).length;
  await notify(ctx, activity, "activity promotion notify failed", {
    userIds: [entry.userId],
    kind: "promoted",
    title: "候补递补成功",
    text: [
      `你已递补成功（活动 ${escapeCardText(activity.title)}，当前 ${total}${
        activity.capacity === undefined ? "" : ` / ${activity.capacity}`
      }）。`,
      ...formatStart(activity),
      `活动群：${activityGroupLabel(ctx, activity)}`,
      "",
      `取消报名：/activity quit ${codeOf(activity)}`,
    ].join("\n"),
  });
}

/** 取消活动：私信所有当事人。 */
export async function notifyActivityCancelled(
  ctx: EnabledContext,
  activity: Activity,
): Promise<void> {
  await notify(ctx, activity, "activity cancel notify failed", {
    userIds: participantIds(ctx, activity),
    kind: "cancelled",
    title: "活动已取消",
    text: [
      `活动 **${escapeCardText(activity.title)}**（${codeOf(activity)}）已取消。`,
      `活动群：${activityGroupLabel(ctx, activity)}`,
      "",
      "如有疑问请联系活动管理者。",
    ].join("\n"),
  });
}

/** 活动字段变更：私信所有当事人，**不往群里发**。 */
export async function notifyActivityChanged(
  ctx: EnabledContext,
  activity: Activity,
  field: string,
): Promise<void> {
  const registered = ctx.activity.listRegistrations(activity.activityId).length;
  await notify(ctx, activity, "activity change notify failed", {
    userIds: participantIds(ctx, activity),
    kind: "changed",
    text: [
      `活动 **${escapeCardText(activity.title)}**（${codeOf(activity)}）有变更：`,
      `- 变更字段：${escapeCardText(field)}`,
      `- 报名：${registered}${
        activity.capacity === undefined ? "" : ` / ${activity.capacity}`
      }`,
      ...formatStart(activity).map((line) => `- ${line}`),
      `- 截止：${formatCloseAt(activity)}`,
      "",
      `查看详情：/activity info ${codeOf(activity)}`,
    ].join("\n"),
  });
}

async function notify(
  ctx: EnabledContext,
  { activityId, groupId }: Activity,
  failureMessage: string,
  notice: Omit<ParticipantNotice, "activityId" | "groupId">,
): Promise<void> {
  const notifications = ctx.activityNotifications;
  if (!notifications || notice.userIds.length === 0) {
    return;
  }
  try {
    await notifications.notifyParticipants({ activityId, groupId, ...notice });
  } catch (error) {
    log.warn(failureMessage, { activityId, error: formatError(error) });
  }
}

/** 活动的当事人（已报名 + 候补，去重）。 */
export function participantIds(ctx: EnabledContext, { activityId }: Activity): string[] {
  return [
    ...new Set(
      [
        ...ctx.activity.listRegistrations(activityId),
        ...ctx.activity.listWaitlist(activityId),
      ].map((item) => item.userId),
    ),
  ];
}
