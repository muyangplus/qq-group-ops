import { PLATFORM_LEVEL_MIN, PlatformLevel } from "../../kernel/enums.js";
import { renderCard, type CardButton } from "../../bot/cardTemplate.js";
import {
  cardFromText,
  type CardResult,
  viewButton,
} from "../../bot/commandKit.js";
import type { NotificationsContext } from "./context.js";
import type { NotificationService } from "./notifications.js";
import {
  NOTIFY_CHANNELS,
  NOTIFY_SCOPE_ALL,
  NOTIFY_TOPIC_META,
  type NotifyChannel,
} from "./notifyTopics.js";

/** 通知中心每页话题数：4 行话题 + 1 行导航 = 卡片 5 行上限。 */
const NOTIFY_PAGE_SIZE = 4;

/**
 * 通知中心（统一订阅入口）。
 *
 * 每个话题一行：「本群 开/关」「全部 开/关」「测试」；私信里没有「本群」范围，
 * 平台类话题（门槛 >= 200，与具体群无关）只给「全部 开/关」「测试」。
 * 超管专属话题只对全局超管显示；每页 4 个话题，底部一行翻页/刷新/帮助。
 */
export function notifyCard(
  ctx: NotificationsContext,
  groupId: string | undefined,
  userId: string,
  notice?: string,
  page = 1,
): CardResult {
  const notifications = ctx.notifications;
  if (!notifications) {
    const card = renderCard({
      title: "通知订阅",
      lines: ["推送服务未启用。"],
      rows: [[viewButton("help", "指令帮助", "help", "home")]],
    });
    return { ok: false, text: card.text, rich: card };
  }

  const isSuperAdmin = ctx.permissions.meetsGlobal(
    userId,
    PlatformLevel.GlobalSuperAdmin,
  );
  const visible = NOTIFY_CHANNELS.filter(
    (topic) =>
      notifications.topicLevel(topic) < PLATFORM_LEVEL_MIN || isSuperAdmin,
  );
  const pageCount = Math.max(1, Math.ceil(visible.length / NOTIFY_PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pageCount);
  const topics = visible.slice(
    (current - 1) * NOTIFY_PAGE_SIZE,
    current * NOTIFY_PAGE_SIZE,
  );

  const lines = [...ctx.helpers.renderNotice(notice)];
  for (const topic of topics) {
    const scopes = notifications.listScopes(userId, topic);
    const parts: string[] = [];
    if (groupId !== undefined) {
      parts.push(`本群 ${scopes.includes(groupId) ? "开" : "关"}`);
    }
    parts.push(`全部 ${scopes.includes(NOTIFY_SCOPE_ALL) ? "开" : "关"}`);
    lines.push(`**${NOTIFY_TOPIC_META[topic].label}**：${parts.join(" · ")}`);
  }
  lines.push(
    "",
    "「全部」= 所有装了机器人的群（绑定是全局的：在一个群绑过 QQ 号即可）。",
    "入群申请需要群管理员及以上、处罚与申诉需要审核员及以上才会推送给你。",
  );

  const rows: CardButton[][] = topics.map((topic) =>
    topicRow(notifications, groupId, userId, topic),
  );
  rows.push(navigationRow(current, pageCount, isSuperAdmin));

  return cardFromText(`通知中心（${current}/${pageCount}）`, lines.join("\n"), {
    rows,
  });
}

/** 一个话题一行：群内话题「本群 / 全部 / 测试」，平台类话题「全部 / 测试」。 */
function topicRow(
  notifications: NotificationService,
  groupId: string | undefined,
  userId: string,
  topic: NotifyChannel,
): CardButton[] {
  const meta = NOTIFY_TOPIC_META[topic];
  const scopes = notifications.listScopes(userId, topic);
  const platformTopic = notifications.topicLevel(topic) >= PLATFORM_LEVEL_MIN;
  const row: CardButton[] = [];
  if (!platformTopic && groupId !== undefined) {
    row.push(
      viewButton(
        `${topic}ThisGroup`,
        `${meta.short}本群`,
        "notify",
        "set",
        topic,
        groupId,
        scopes.includes(groupId) ? "off" : "on",
      ),
    );
  }
  row.push(
    viewButton(
      `${topic}AllGroups`,
      `${meta.short}全部`,
      "notify",
      "set",
      topic,
      NOTIFY_SCOPE_ALL,
      scopes.includes(NOTIFY_SCOPE_ALL) ? "off" : "on",
    ),
  );
  row.push(viewButton(`${topic}Test`, "测试", "notify", "test", topic));
  return row;
}

/** 底部导航行：翻页 + 刷新（+ 超管改门槛）+ 帮助。 */
function navigationRow(
  current: number,
  pageCount: number,
  showLevels: boolean,
): CardButton[] {
  const row: CardButton[] = [];
  if (current > 1) {
    row.push(viewButton("prev", "上一页", "notify", "view", current - 1));
  }
  if (current < pageCount) {
    row.push(viewButton("next", "下一页", "notify", "view", current + 1));
  }
  row.push(viewButton("refresh", "刷新", "notify", "view", current));
  if (showLevels) {
    row.push(viewButton("levels", "门槛", "notify", "level"));
  }
  row.push(viewButton("help", "帮助", "help", "topic", "notify"));
  return row;
}
