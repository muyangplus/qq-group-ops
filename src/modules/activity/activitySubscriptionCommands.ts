import { getLogger } from "../../kernel/logger.js";
import type { CardButton } from "../../bot/cardTemplate.js";
import { cardFromText, viewButton, type CardResult } from "../../bot/commandKit.js";
import { activityHelpButton, renderResult } from "./activityReplies.js";
import type { ActivityContext } from "./context.js";

/**
 * 新活动订阅：按群订阅，发布新活动时私信订阅者。
 *
 * 状态在 `ActivityNotificationService`；它没装配时用内存兜底表（只记「是否已订阅」）。
 */

const log = getLogger("admin-commands");

const fallbackKey = (groupId: string, userId: string): string =>
  `${groupId}\u0000${userId}`;

export function isSubscribedTo(
  ctx: ActivityContext,
  groupId: string,
  userId: string,
): boolean {
  return ctx.activityNotifications
    ? ctx.activityNotifications.isSubscribed(groupId, userId)
    : ctx.helpers.fallbackSubscriptions.has(fallbackKey(groupId, userId));
}

function setSubscribed(
  ctx: ActivityContext,
  groupId: string,
  userId: string,
  subscribed: boolean,
): void {
  const { activityNotifications: notifications } = ctx;
  const { fallbackSubscriptions } = ctx.helpers;
  const key = fallbackKey(groupId, userId);
  if (subscribed) {
    notifications
      ? notifications.subscribe(groupId, userId)
      : fallbackSubscriptions.add(key);
  } else {
    notifications
      ? notifications.unsubscribe(groupId, userId)
      : fallbackSubscriptions.delete(key);
  }
}

function subscribedGroups(ctx: ActivityContext, userId: string): string[] {
  if (ctx.activityNotifications) {
    return ctx.activityNotifications.listSubscribedGroups(userId);
  }
  return [...ctx.helpers.fallbackSubscriptions]
    .map((key) => key.split("\u0000")[0] ?? "")
    .filter((groupId) => groupId.length > 0);
}

/** 订阅开关按钮：文字是当前状态，点击切换。 */
export function subscribeToggleButton(
  id: string,
  groupId: string,
  subscribed: boolean,
): CardButton {
  return viewButton(
    id,
    subscribed ? "订阅 开" : "订阅 关",
    "activity",
    "subscribe",
    groupId,
    subscribed ? "off" : "on",
  );
}

/**
 * 订阅开关（`cb:activity:subscribe:<群>:<on|off>`）：任意成员可切换。
 *
 * 只服务回调按钮：老指令 `/activity subscribe|unsubscribe` 已删除（ADR-0051）。
 * 按钮没带群时用点击所在的群，并在「开 / 关」之间翻转。
 */
export function subscribeCard(
  ctx: ActivityContext,
  input: {
    userId: string;
    replyGroupId: string | undefined;
    target: string | undefined;
    enabled: boolean | undefined;
  },
): CardResult {
  const { userId, target } = input;
  const groupId = target
    ? (ctx.helpers.resolveTargetGroupId(undefined, target) ?? target)
    : input.replyGroupId;
  if (!groupId) {
    return renderResult(
      {
        title: "新活动订阅",
        lines: [
          "没拿到要操作的群：请在活动卡片上点「订阅」按钮，或用 `/notify` 打开通知中心。",
          "（老指令 `/activity subscribe` 已删除。）",
        ],
        rows: [[activityHelpButton("指令帮助")]],
      },
      false,
    );
  }
  const before = isSubscribedTo(ctx, groupId, userId);
  const after = input.enabled ?? (target === undefined ? !before : true);
  const changed = after !== before;
  if (changed) {
    setSubscribed(ctx, groupId, userId, after);
    log.info("activity subscription toggled", {
      groupId,
      userId,
      subscribed: after,
    });
  }
  const groups = subscribedGroups(ctx, userId);
  const lines = [
    `**本群**：${ctx.helpers.groupLabel(groupId)}`,
    `**订阅状态**：${after ? "已订阅" : "未订阅"}`,
    changed
      ? `**结果**：已${after ? "订阅" : "取消订阅"}新活动通知`
      : "**结果**：订阅状态未变化",
    "",
    "订阅后：该群发布新活动时会私信发你一张活动卡；不会再往群里发通知。",
    `**已订阅的群**：${groups.map((id) => ctx.helpers.groupLabel(id)).join("、") || "无"}`,
    "",
    "说明：机器人无法 @全体成员；主动私信有人数限额，因此只推送给订阅者与当事人。",
  ];
  return cardFromText("新活动订阅", lines.join("\n"), {
    rows: [
      [
        subscribeToggleButton("toggle", groupId, after),
        activityHelpButton("订阅帮助"),
      ],
    ],
  });
}
