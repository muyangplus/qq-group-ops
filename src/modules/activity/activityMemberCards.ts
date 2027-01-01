import { escapeCardText, renderCard, type CardButton } from "../../bot/cardTemplate.js";
import type { RichMessage } from "../../bot/richMessages.js";
import {
  activityButton,
  code as codeOf,
  formatCloseAt,
  formatLinks,
  formatRules,
  formatStart,
  type ActivityCardInput,
  type CardView,
} from "./activityCardsCore.js";
import type { Activity } from "./activityCore.js";
import { isFull } from "./activityRegistration.js";

/** 发到群里、所有人可见的卡片：成员卡与满员广播卡。 */

/** 成员卡：发布活动时发到群里的那张。 */
export function renderMemberCard(view: CardView, input: ActivityCardInput): RichMessage {
  const { activity } = input;
  const code = codeOf(activity);
  const groupLabel =
    input.groupLabel ?? (activity.groupNumber || activity.groupId);

  const lines = [
    ...(activity.description ? [escapeCardText(activity.description), ""] : []),
    `活动群：${escapeCardText(groupLabel)}`,
    signupCountLine(input),
    `候补：${(input.waitlist ?? []).length} 人`,
    ...formatStart(activity),
    `截止：${formatCloseAt(activity, view.now)}`,
    ...formatRules(activity),
    ...(activity.questions?.length
      ? [`报名时需填写：${activity.questions.map(({ label }) => escapeCardText(label)).join("、")}`]
      : []),
    ...formatLinks(activity),
  ];

  const rows: CardButton[][] = [
    [
      activityButton("join", "我要报名", "join", code, {
        style: 1,
        modal: {
          content: "确认报名该活动？",
          confirmText: "报名",
          cancelText: "取消",
        },
      }),
      activityButton("quit", "取消报名", "quit", code, {
        style: 3,
        modal: {
          content: "确认取消报名？",
          confirmText: "取消报名",
          cancelText: "返回",
        },
      }),
    ],
    [
      activityButton("info", "活动详情", "info", code),
      // 「报名名单」只有管理者能看到（回调里还会再校验一次）
      ...(input.canManage
        ? [activityButton("signups", "报名名单", "signups", code, 1)]
        : []),
    ],
  ];
  if (activity.groupId.length > 0) {
    rows.push([subscribeButton(view, activity.groupId, input.viewerId)]);
  }

  return renderCard({
    title: activity.title,
    lines,
    rows,
    // 按钮不可用时的兜底指令：只保留报名 / 取消（详情本来就有按钮）
    footer: [`报名：/activity join ${code} · 取消报名：/activity quit ${code}`],
  });
}

function signupCountLine({ activity, registrations }: ActivityCardInput): string {
  const count = registrations.length;
  if (activity.capacity === undefined) {
    return `报名：${count} 人（不限名额）`;
  }
  return isFull(activity, count)
    ? `报名：${count} / ${activity.capacity} · 已满，可进候补`
    : `报名：${count} / ${activity.capacity}`;
}

/** 满员广播卡（§B4）：报名后恰好满员时发到**所有绑定群**。 */
export function renderFullCard(view: CardView, input: ActivityCardInput): RichMessage {
  const { activity } = input;
  const { capacity, groupId } = activity;
  const code = codeOf(activity);
  const registered = input.registrations.length;
  return renderCard({
    title: `活动已满 ${code}`,
    lines: [
      `**${escapeCardText(activity.title)}**`,
      capacity === undefined
        ? `活动已满 ${registered} 人`
        : `活动已满 ${registered} / ${capacity}`,
      `后续报名将自动进入候补队列（当前候补 ${(input.waitlist ?? []).length} 人）`,
      `截止：${formatCloseAt(activity, view.now)}`,
    ],
    rows: [
      [
        activityButton("info", "活动详情", "info", code),
        ...(groupId.length > 0
          ? [subscribeButton(view, groupId, input.viewerId)]
          : []),
      ],
    ],
    footer: [`候补报名：/activity join ${code}`],
  });
}

/** 活动开始前私信给已报名的人。 */
export function renderStartReminderCard(activity: Activity, groupLabel: string): RichMessage {
  const code = codeOf(activity);
  return renderCard({
    title: "活动即将开始",
    lines: [
      `**${escapeCardText(activity.title)}**`,
      ...formatStart(activity),
      `活动群：${escapeCardText(groupLabel)}`,
      ...formatLinks(activity),
    ],
    rows: [
      [
        activityButton("info", "活动详情", "info", code),
        activityButton("quit", "取消报名", "quit", code, {
          style: 3,
          modal: {
            content: "确认取消报名？",
            confirmText: "取消报名",
            cancelText: "返回",
          },
        }),
      ],
    ],
    footer: [`你已报名该活动。如无法参加，请取消报名：/activity quit ${code}`],
  });
}

/** 订阅开关按钮：显示查看者当前的订阅状态，点击切换。 */
export function subscribeButton(
  view: CardView,
  groupId: string,
  userId: string | undefined,
): CardButton {
  const subscribed =
    userId !== undefined && (view.options.isSubscribed?.(groupId, userId) ?? false);
  return activityButton(
    "subscribe",
    `订阅 ${subscribed ? "开" : "关"}`,
    "subscribe",
    groupId,
    subscribed ? "off" : "on",
    { style: subscribed ? 4 : undefined },
  );
}
