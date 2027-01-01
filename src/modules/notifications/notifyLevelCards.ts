import { describeLevel, PlatformLevel } from "../../kernel/enums.js";
import { CARD_MAX_ROWS, type CardButton } from "../../bot/cardTemplate.js";
import {
  actionButton,
  cardFromText,
  type CardResult,
  type CommandResult,
  formatError,
  viewButton,
} from "../../bot/commandKit.js";
import type { NotificationsContext } from "./context.js";
import { notifyCard } from "./notifyCards.js";
import {
  isNotifyChannel,
  NOTIFY_CHANNELS,
  NOTIFY_TOPIC_META,
} from "./notifyTopics.js";

/** 门槛的中文写法：`-1` 在通知里是「不限」，不是「拉黑」。 */
function notifyLevelLabel(level: number): string {
  return level <= 0 ? "不限" : describeLevel(level);
}

/**
 * 超管子卡：查看 / 修改各话题的**接收门槛**（§H8）。
 *
 * 卡片键盘打不了数字，所以每个话题的按钮只「把指令填进输入框」（`fillOnly`），
 * 数值由超管自己敲；另给一个「恢复默认」按钮，改砸了能一键回退。
 * 每行两个话题 + 1 行底部，**话题超过一页能放下的数量时分页**（卡片键盘上限 5 行）。
 */
export function notifyLevelPanel(
  ctx: NotificationsContext,
  userId: string,
  notice?: string,
  page = 1,
): CardResult {
  if (!ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)) {
    return {
      ...cardFromText("权限不足", "话题门槛仅全局超管能查看和修改。"),
      ok: false,
    };
  }
  const notifications = ctx.notifications;
  if (!notifications) {
    return notifyCard(ctx, undefined, userId, notice);
  }
  // 每行 2 个话题；留 1 行「恢复默认 / 返回」+ 1 行翻页（键盘上限 5 行）
  const topicsPerPage = (CARD_MAX_ROWS - 2) * 2;
  const pageCount = Math.max(1, Math.ceil(NOTIFY_CHANNELS.length / topicsPerPage));
  const current = Math.min(Math.max(1, page), pageCount);
  const visible = NOTIFY_CHANNELS.slice(
    (current - 1) * topicsPerPage,
    current * topicsPerPage,
  );
  const lines = [...ctx.helpers.renderNotice(notice)];
  for (const topic of visible) {
    lines.push(
      `- **${NOTIFY_TOPIC_META[topic].label}**：${notifyLevelLabel(notifications.topicLevel(topic))}`,
    );
  }
  lines.push(
    "",
    "修改方法：点击下方按钮（仅填入指令）后补充数值发送，或直接发送 `/notify level <话题> <数值>`。",
    "数值：`-1` = 不限 · `110` 群成员 / `120` 审核员 / `130` 群管理员 / `140` 本群超管 · `210`–`240` 平台档；",
    "门槛全局统一，修改后对所有群生效。",
  );

  const rows: CardButton[][] = [];
  for (let index = 0; index < visible.length; index += 2) {
    rows.push(
      visible.slice(index, index + 2).map((topic) =>
        actionButton(
          `${topic}Level`,
          `${NOTIFY_TOPIC_META[topic].short}改`,
          `/notify level ${topic} `,
          { fillOnly: true },
        ),
      ),
    );
  }
  const nav: CardButton[] = [];
  if (current > 1) {
    nav.push(viewButton("prev", "上一页", "notify", "level", current - 1));
  }
  if (current < pageCount) {
    nav.push(viewButton("next", "下一页", "notify", "level", current + 1));
  }
  rows.push([
    viewButton("levelReset", "恢复默认", "notify", "levelReset"),
    viewButton("back", "返回通知中心", "notify", "view"),
  ]);
  if (nav.length > 0) {
    rows.push(nav);
  }
  return cardFromText(
    pageCount > 1
      ? `通知中心 · 话题门槛（${current}/${pageCount}）`
      : "通知中心 · 话题门槛",
    lines.join("\n"),
    { rows },
  );
}

/** 回调：恢复默认门槛（超管）。 */
export function notifyResetLevelsCard(
  ctx: NotificationsContext,
  userId: string,
  replyGroupId?: string,
): CardResult {
  if (!ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)) {
    return {
      ...cardFromText("权限不足", "话题门槛仅全局超管能修改。"),
      ok: false,
    };
  }
  if (!ctx.notifications) {
    return { ...cardFromText("通知中心", "推送服务未启用。"), ok: false };
  }
  ctx.notifications.resetTopicLevels();
  return notifyLevelPanel(
    ctx,
    userId,
    `${ctx.helpers.mention(replyGroupId, userId)}已恢复全部话题的默认门槛。`,
  );
}

/** `/notify level [话题] [数值]`：看 / 改话题门槛（仅全局超管）。 */
export function handleNotifyLevel(
  ctx: NotificationsContext,
  userId: string,
  groupId: string | undefined,
  parts: readonly string[],
): CommandResult {
  if (!ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)) {
    return { ok: false, text: "权限不足：话题门槛仅全局超管能查看和修改。" };
  }
  if (!ctx.notifications) {
    return { ok: false, text: "推送服务未启用。" };
  }
  const topic = (parts[2] ?? "").trim().toLowerCase();
  const raw = (parts[3] ?? "").trim();
  if (topic.length === 0) {
    return notifyLevelPanel(ctx, userId);
  }
  if (!isNotifyChannel(topic)) {
    return {
      ok: false,
      text: `未知话题：${topic}。可用：${NOTIFY_CHANNELS.join(" / ")}`,
    };
  }
  if (!/^-?\d+$/u.test(raw)) {
    return {
      ok: false,
      text: `数值不合法：${raw || "（空）"}。用法：/notify level <话题> <数值>（-1 = 不限、110–140 群内档、210–240 平台档）。`,
    };
  }
  try {
    ctx.notifications.setTopicLevel(topic, Number.parseInt(raw, 10));
  } catch (error) {
    return {
      ok: false,
      text: formatError(error),
    };
  }
  return notifyLevelPanel(
    ctx,
    userId,
    `${ctx.helpers.mention(groupId, userId)}已把「${NOTIFY_TOPIC_META[topic].label}」的门槛改为 ${notifyLevelLabel(
      ctx.notifications.topicLevel(topic),
    )}。`,
  );
}
