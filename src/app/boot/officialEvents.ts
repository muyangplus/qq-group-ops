import { ActivityStatus } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import type { Runtime } from "../runtimeTypes.js";
import { escapeCardText, renderCard } from "../../bot/cardTemplate.js";
import {
  NOTIFY_SCOPE_ALL,
  topicOfOfficialEvent,
} from "../../modules/notifications/notifyTopics.js";
import {
  describeBotAccessChange,
  receivesAllMessages,
} from "../../modules/notifications/botAccessChange.js";
import {
  isFriendAddEvent,
  sendSharedActivity,
  sharedActivityCode,
} from "../../modules/activity/activityShare.js";
import {
  botJoinedGroupCard,
  newFriendCard,
} from "../../modules/guide/newcomerGuide.js";
import { sendWelcome } from "../../modules/guide/welcome.js";
import { deliverCard } from "./deliverCard.js";

const log = getLogger("main");

function isRecordLike(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 取第一个非空字符串字段（官方不同事件的下划线写法不完全一致）。 */
function firstString(
  data: Record<string, unknown>,
  ...keys: string[]
): string | undefined {
  for (const key of keys) {
    const value = data[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
    if (typeof value === "number") {
      return String(value);
    }
  }
  return undefined;
}

/**
 * 官方事件的统一入口（WS 与 Webhook 共用）：
 *
 * 1. `GROUP_MEMBER_ADD` / `GROUP_MEMBER_REMOVE` → 记进出；离群只记录，不发私信；
 * 2. `GROUP_MEMBER_ADD` → 尝试**群内迎新**（`/rules set welcome on`，默认关）；
 * 3. 从活动分享链接加的好友 → 私信活动卡，不再通知超管（扫码的人多时会刷屏）；
 * 4. 加好友、机器人进群 → 私信对方使用引导（热配置 `newcomerGuideEnabled`，默认关）；
 * 5. 机器人的权限变化 → 说清「现在做不了什么、怎么恢复」的私信卡；
 * 6. 其余按原有口径给全部全局超管出一张告警卡（每类型一次，由 mapper 去重）。
 */
export async function handleOfficialEvent(
  runtime: Runtime,
  info: { eventType: string; payload: unknown },
): Promise<void> {
  const recorded = recordMemberChange(runtime, info);
  if (recorded && info.eventType === "GROUP_MEMBER_REMOVE") {
    return;
  }
  if (info.eventType === "GROUP_MEMBER_ADD") {
    await maybeWelcomeMember(runtime, info.payload);
  }
  if (await sendActivityToNewFriend(runtime, info)) {
    return;
  }
  await sendNewcomerGuide(runtime, info);
  if (await notifyBotAccessChange(runtime, info)) {
    return;
  }
  await alertUnknownEvent(runtime, info);
}

async function sendActivityToNewFriend(
  runtime: Runtime,
  { eventType, payload }: { eventType: string; payload: unknown },
): Promise<boolean> {
  const code = sharedActivityCode(eventType, payload);
  const userId = isRecordLike(payload)
    ? firstString(payload, "openid", "user_openid")
    : undefined;
  return code !== undefined && userId !== undefined && !runtime.stop.silenced()
    ? sendSharedActivity(runtime.commandService.context, code, userId)
    : false;
}

/** 发完照样走后面的通用通知：超管仍会知道谁加了好友、机器人进了哪个群。 */
async function sendNewcomerGuide(
  runtime: Runtime,
  { eventType, payload }: { eventType: string; payload: unknown },
): Promise<void> {
  if (
    !runtime.platform.get("newcomerGuideEnabled") ||
    runtime.stop.silenced() ||
    !isRecordLike(payload)
  ) {
    return;
  }
  if (isFriendAddEvent(eventType)) {
    const userId = firstString(payload, "openid", "user_openid");
    if (userId !== undefined) {
      await deliverCard(runtime, [userId], newFriendCard(), "newcomer guide not delivered");
    }
    return;
  }
  const groupId = firstString(payload, "group_openid");
  const inviter = firstString(payload, "op_member_openid");
  if (eventType === "GROUP_ADD_ROBOT" && groupId !== undefined && inviter !== undefined) {
    await deliverCard(
      runtime,
      [inviter],
      botJoinedGroupCard(runtime.display.group(groupId)),
      "newcomer guide not delivered",
    );
  }
}

/** 记一次进群或离群；不是这两类事件、或缺群和成员 ID 时返回 `false`。 */
function recordMemberChange(
  runtime: Runtime,
  { eventType, payload }: { eventType: string; payload: unknown },
): boolean {
  const joined = eventType === "GROUP_MEMBER_ADD";
  if (!joined && eventType !== "GROUP_MEMBER_REMOVE") {
    return false;
  }
  const data = isRecordLike(payload) ? payload : {};
  const groupId = firstString(data, "group_openid", "groupopenid");
  const userId = firstString(data, "member_openid", "memberopenid");
  if (groupId === undefined || userId === undefined) {
    return false;
  }
  const at = eventTime(data);
  if (joined) {
    runtime.memberChanges.recordJoin(groupId, userId, at);
  } else {
    runtime.memberChanges.recordLeave(groupId, userId, at);
  }
  log.debug("group member change recorded", { eventType, groupId });
  return true;
}

/**
 * 机器人被取消管理员、关掉权限等：私信订阅了「机器人权限变化」的人（默认超管）。
 *
 * 返回 `false` = 不是这类事件或内容认不出来，交给通用告警卡原样转告。
 */
async function notifyBotAccessChange(
  runtime: Runtime,
  { eventType, payload }: { eventType: string; payload: unknown },
): Promise<boolean> {
  const data = isRecordLike(payload) ? payload : {};
  const groupId = firstString(data, "group_openid");
  if (groupId === undefined) {
    return false;
  }
  const receivesAll = receivesAllMessages(eventType, data);
  if (receivesAll !== undefined) {
    runtime.groupMessageMode.setEnabled(groupId, receivesAll);
  }
  const change = describeBotAccessChange(eventType, data);
  if (change === undefined) {
    return false;
  }
  const operator = firstString(data, "op_member_openid");
  const card = renderCard({
    title: change.title,
    lines: [
      `**群**：${escapeCardText(runtime.display.group(groupId))}`,
      ...change.lines,
      "",
      ...(operator
        ? [`**操作人**：${escapeCardText(runtime.display.user(operator))}`]
        : []),
      `**时间**：${formatDisplayTime(eventTime(data))}`,
    ],
  });
  const recipients = runtime.notifications.subscribersFor(groupId, "bot_access");
  for (const userId of recipients) {
    await runtime.notifications.sendPrivateCard(
      userId,
      runtime.notifications.withUnsubscribeRow(
        card,
        "bot_access",
        runtime.notifications.scopeForDelivery(userId, groupId, "bot_access"),
        userId,
      ),
    );
  }
  log.info("bot access change notified", {
    eventType,
    groupId,
    restored: change.restored,
    recipients: recipients.length,
  });
  return true;
}

/** 官方事件时间（Unix 秒）；没带就用收到的时间。 */
function eventTime(data: Record<string, unknown>): Date {
  const seconds = Number(data.timestamp);
  return Number.isFinite(seconds) && seconds > 0
    ? new Date(seconds * 1_000)
    : new Date();
}

/** `GROUP_MEMBER_ADD` → 群内迎新（成员 openid 缺失或没开迎新时什么都不做）。 */
async function maybeWelcomeMember(
  runtime: Runtime,
  payload: unknown,
): Promise<void> {
  const data = isRecordLike(payload) ? payload : undefined;
  const groupId = data
    ? firstString(data, "group_openid", "groupopenid")
    : undefined;
  const memberId = data
    ? firstString(data, "member_openid", "memberopenid")
    : undefined;
  if (!groupId || !memberId) {
    return;
  }
  const outcome = await sendWelcome(
    {
      configStore: runtime.configStore,
      sender: runtime.richMessages,
      hasOpenActivity: (id) =>
        runtime.activity
          .listActivities(id)
          .some(
            (activity) =>
              activity.status === ActivityStatus.Open &&
              !runtime.activity.isRegistrationClosed(activity),
          ),
    },
    groupId,
    memberId,
  );
  if (outcome === "sent") {
    log.info("welcome sent", { groupId });
  }
}

/**
 * 机器人/群成员变动：
 *
 * - `GROUP_ADD_ROBOT` = **机器人被拉进群**；
 * - `GROUP_DEL_ROBOT` = **机器人被移出群**（带 `op_member_openid` 操作人）；
 * - `GROUP_MEMBER_ADD` = **群成员加入**（payload 只有 `group_openid` + `member_openid`，
 *   没有操作人字段）—— **不是**「机器人入群」：机器人自己入群走 `GROUP_ADD_ROBOT`。
 *   ⚠️ 待真机核对：若把机器人拉进测试群时也收到 `GROUP_MEMBER_ADD`（机器人也是成员），
 *   说明它还会因机器人入群触发；payload 里没有任何能识别「机器人自己」的字段，
 *   届时应由官方文档或实际 openid 对比来决定怎么挡（目前只记日志、不做猜测）。
 */
const BOT_MEMBERSHIP_EVENTS: Record<
  string,
  "added" | "removed" | "member_added"
> = {
  GROUP_ADD_ROBOT: "added",
  GROUP_DEL_ROBOT: "removed",
  GROUP_MEMBER_ADD: "member_added",
};

/**
 * 未处理事件类型：私信**订阅了该话题的人**（默认超管开，可退订；未知事件每类型一次）。
 *
 * 其中「机器人入群 / 被移出群 / 群成员加入 / 好友变动」各自对应一个话题，
 * 标题与正文写清楚发生了什么，不再报「未知事件」。
 *
 * 内容含类型、顶层字段名与**截断后的 payload**（用户确认要原文，便于直接判断怎么映射）——
 * 注意 payload 里可能含用户 openid / 发言内容，只发给订阅者；文本一律过 `escapeCardText`
 * （真机踩过：JSON 里的成对下划线被 Markdown 当斜体吃掉，`scene_param` 显示成 `sceneparam`）。
 */
async function alertUnknownEvent(
  runtime: Runtime,
  info: { eventType: string; payload: unknown },
): Promise<void> {
  const topic = topicOfOfficialEvent(info.eventType);
  const recipients = runtime.notifications.topicSubscribers(topic);
  if (recipients.length === 0) {
    // 没人订阅这类通知是正常状态（不是错误），只留 debug
    log.debug("no subscribers for official event", {
      eventType: info.eventType,
      topic,
    });
    return;
  }
  const membership = BOT_MEMBERSHIP_EVENTS[info.eventType];
  const data = isRecordLike(info.payload) ? info.payload : undefined;
  const payload =
    typeof info.payload === "string"
      ? info.payload
      : (() => {
          try {
            return JSON.stringify(info.payload) ?? String(info.payload);
          } catch {
            return String(info.payload);
          }
        })();
  const keys = data ? Object.keys(data).slice(0, 20) : [];
  const groupId = data
    ? firstString(data, "group_openid", "groupopenid")
    : undefined;
  const operator = data
    ? firstString(data, "op_member_openid", "member_openid", "openid")
    : undefined;
  const payloadLine = escapeCardText(payload, 800);

  const lines = [
    `**事件类型**：${info.eventType}`,
    ...(groupId
      ? [`**群**：${runtime.identityMap.getGroupNumber(groupId) ?? groupId}`]
      : []),
    ...(operator ? [`**相关成员**：${operator}`] : []),
    `**时间**：${formatDisplayTime(new Date())}`,
    "",
    `**顶层字段**：${escapeCardText(
      keys.length > 0 ? keys.join("、") : "（非对象）",
    )}`,
    "",
    "**原始 payload（截断 800 字）**：",
    payloadLine,
  ];
  const card = renderCard({
    title:
      membership === "added"
        ? "机器人入群"
        : membership === "removed"
          ? "机器人被移出群"
          : membership === "member_added"
            ? "群成员加入"
            : topic === "friend"
              ? "好友变动"
              : topic === "bot_access"
                ? "机器人权限变化"
                : "未知事件类型",
    lines,
    footer: [
      "可在 /notify 里调整或退订这类通知（卡片底部也有「取消订阅」按钮）。",
      ...(topic === "member_join"
        ? [
            "迎新已可用：群管理员在群内发送 /rules →「更多设置 → 迎新」，或 /rules set welcome on。",
          ]
        : []),
      ...(topic === "unknown_event"
        ? ["该事件类型目前没有被机器人处理；如需支持请告知开发者。"]
        : []),
    ],
  });
  for (const userId of recipients) {
    // 每张卡底部带「取消订阅此通知」，按钮只允许收件人本人点 → 每人一张
    await runtime.notifications.sendPrivateCard(
      userId,
      runtime.notifications.withUnsubscribeRow(
        card,
        topic,
        NOTIFY_SCOPE_ALL,
        userId,
      ),
    );
  }
  log.info("official event alerted", {
    eventType: info.eventType,
    topic,
    recipients: recipients.length,
  });
}
