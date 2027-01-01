import { getLogger } from "../../kernel/logger.js";
import { extractPageToken } from "../../bot/callbackData.js";
import { renderCard } from "../../bot/cardTemplate.js";
import {
  type CardResult,
  type CommandResult,
  isGlobalTarget,
  viewButton,
} from "../../bot/commandKit.js";
import type { NotificationsContext } from "./context.js";
import type { NotificationService } from "./notifications.js";
import { notifyCard } from "./notifyCards.js";
import { handleNotifyLevel } from "./notifyLevelCards.js";
import {
  isNotifyChannel,
  NOTIFY_CHANNELS,
  NOTIFY_SCOPE_ALL,
  NOTIFY_TOPIC_META,
  type NotifyChannel,
} from "./notifyTopics.js";

export { notifyCard } from "./notifyCards.js";
export { notifyResetLevelsCard } from "./notifyLevelCards.js";

const log = getLogger("notify-commands");

/**
 * 统一通知订阅菜单（唯一入口）。
 *
 * 所有话题共用一张 `notification_subscriptions` 表（存储键 `话题:范围`），
 * 订阅用通知中心那张卡的按钮，或 `/notify on|off`；话题元数据统一在 `notifyTopics.ts`。
 */

/** 卡片上「话题 · 范围」的写法。 */
function subscriptionLabel(
  ctx: NotificationsContext,
  topic: NotifyChannel,
  scope: string,
): string {
  const scopeText =
    scope === NOTIFY_SCOPE_ALL
      ? "全部群"
      : `群 ${ctx.helpers.groupLabel(scope)}`;
  return `${NOTIFY_TOPIC_META[topic].label} · ${scopeText}`;
}

/** 回调：订阅开关（`cb:notify:set:<频道>:<范围>:<on|off>`）。 */
export function notifyToggleCard(
  ctx: NotificationsContext,
  channel: string,
  scope: string,
  enabled: boolean,
  userId: string,
  replyGroupId?: string,
): CardResult {
  const groupId = scope === NOTIFY_SCOPE_ALL ? undefined : scope;
  if (!ctx.notifications || !isNotifyChannel(channel) || scope.length === 0) {
    return notifyCard(ctx, groupId, userId);
  }
  const label = subscriptionLabel(ctx, channel, scope);
  const notice = ctx.helpers.mention(replyGroupId, userId);

  if (!enabled) {
    const removed = ctx.notifications.unsubscribe(userId, scope, channel);
    return notifyCard(
      ctx,
      groupId,
      userId,
      `${notice}${removed ? `已关闭：${label}。` : `${label} 本来就是关闭的。`}`,
    );
  }

  // 与推送时的收件人判定走**同一份**门槛判据，免得「订阅成功但永远收不到」
  const check = ctx.notifications.checkTopicReach(userId, channel, scope);
  if (!check.ok) {
    // 订阅失败要带 `ok: false`（卡片内容仍是菜单，方便直接改订别的频道）
    return {
      ...notifyCard(ctx, groupId, userId, `${notice}${check.reason}`),
      ok: false,
    };
  }
  ctx.notifications.subscribe(userId, scope, channel);
  log.info("notification subscription updated via callback", {
    channel,
    scope,
    userId,
  });
  return notifyCard(ctx, groupId, userId, `${notice}已开启：${label}。`);
}

/**
 * 回调：`cb:notify:unsub:<话题>:<范围>` —— 推送卡底部的「取消订阅此通知」。
 *
 * 退订立刻生效（不再弹二次确认），回执卡附「重新订阅」按钮防误点；
 * 默认开的话题同时落一行退订墓碑，重启不会被重新种上。
 */
export function notifyUnsubscribeCard(
  ctx: NotificationsContext,
  topic: string,
  scope: string,
  userId: string,
  replyGroupId?: string,
): CardResult {
  if (!ctx.notifications || !isNotifyChannel(topic) || scope.length === 0) {
    return notifyCard(ctx, undefined, userId);
  }
  const removed = ctx.notifications.unsubscribe(userId, scope, topic);
  const label = subscriptionLabel(ctx, topic, scope);
  const notice = ctx.helpers.mention(replyGroupId, userId);
  const card = renderCard({
    title: "取消订阅",
    lines: [
      `${notice}${removed ? `已取消：${label}。` : `${label} 本来就是关闭的。`}`,
      "",
      "误点了可以点「重新订阅」，或随时用 `/notify` 打开通知中心。",
    ],
    rows: [
      [
        viewButton("resub", "重新订阅", "notify", "set", topic, scope, "on"),
        viewButton("back", "通知中心", "notify", "view"),
      ],
    ],
  });
  return { ok: true, text: card.text, rich: card };
}

/** `/notify`：打开统一订阅菜单；`/notify test [频道]` 直接自检某个频道。 */
export async function handleNotify(
  ctx: NotificationsContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  if (!ctx.notifications) {
    return { ok: false, text: "推送服务未启用。" };
  }
  const arg = (parts[1] ?? "").trim().toLowerCase();
  if (arg === "level" || arg === "门槛") {
    return handleNotifyLevel(ctx, userId, groupId, parts);
  }
  if (arg === "test" || arg === "测试") {
    const requested = (parts[2] ?? "").trim();
    const channel: NotifyChannel = isNotifyChannel(requested)
      ? requested
      : "join";
    return notifyTestCard(ctx, channel, userId, groupId, groupId);
  }
  if (arg === "on" || arg === "off") {
    return switchTopic(ctx, groupId, userId, arg === "on", parts.slice(2));
  }
  return notifyCard(ctx, groupId, userId, undefined, extractPageToken(parts).page);
}

/** `/notify on|off <话题> [全部|群号]`；群里不写范围就是本群。 */
function switchTopic(
  ctx: NotificationsContext,
  groupId: string | undefined,
  userId: string,
  enabled: boolean,
  [topic, range]: readonly string[],
): CommandResult {
  const isAll = range === "全部" || isGlobalTarget(range);
  const scope = isAll
    ? NOTIFY_SCOPE_ALL
    : ctx.helpers.resolveTargetGroupId(groupId, range);
  if (!isNotifyChannel(topic) || scope === undefined) {
    return {
      ok: false,
      text:
        "用法：/notify on|off <话题> [全部]；私信里要写「全部」或群号。\n" +
        `话题：${NOTIFY_CHANNELS.join("、")}`,
    };
  }
  return notifyToggleCard(ctx, topic, scope, enabled, userId, groupId);
}

/** 回调 / 指令：给自己发一张该频道的测试卡，验证推送通道；回执是通知中心卡。 */
export async function notifyTestCard(
  ctx: NotificationsContext,
  channel: NotifyChannel,
  userId: string,
  replyGroupId?: string,
  groupId?: string,
): Promise<CardResult> {
  if (!ctx.notifications) {
    return notifyCard(ctx, groupId, userId);
  }
  const { ok, notice } = await sendTopicTest(
    ctx,
    ctx.notifications,
    channel,
    userId,
    groupId,
  );
  const mention = ctx.helpers.mention(replyGroupId, userId);
  return { ...notifyCard(ctx, groupId, userId, `${mention}${notice}`), ok };
}

async function sendTopicTest(
  ctx: NotificationsContext,
  notifications: NotificationService,
  channel: NotifyChannel,
  userId: string,
  groupId: string | undefined,
): Promise<{ ok: boolean; notice: string }> {
  if (channel === "join") {
    // 入群申请那张测试卡带「查看待审批」按钮，沿用它（验证按钮通道）
    const result = await notifications.sendTestCard(userId, groupId);
    return { ok: result.ok, notice: result.text.split("\n")[0] ?? "" };
  }
  const meta = NOTIFY_TOPIC_META[channel];
  const card = renderCard({
    title: `${meta.label}测试`,
    lines: [
      `能看到这张卡片说明「${meta.label}」推送通道正常。`,
      `- 用途：${meta.hint}`,
      groupId
        ? `- 群：${ctx.helpers.groupLabel(groupId)}`
        : "- 群：私信中触发，未指定群",
    ],
    rows: [[viewButton("back", "返回订阅", "notify", "view")]],
  });
  const sent = await notifications.sendPrivateCard(userId, card);
  return {
    ok: sent.ok,
    notice: sent.ok
      ? "已发送测试卡片，请查看私聊。"
      : `测试推送失败：${sent.detail}`,
  };
}
