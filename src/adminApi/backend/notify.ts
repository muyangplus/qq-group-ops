import { getLogger } from "../../kernel/logger.js";
import type { NotificationDelivery } from "../../modules/notifications/notificationRepository.js";
import type { NotificationService } from "../../modules/notifications/notifications.js";
import {
  NOTIFY_CHANNELS,
  NOTIFY_SCOPE_ALL,
  NOTIFY_TOPIC_META,
  type NotifyChannel,
} from "../../modules/notifications/notifyTopics.js";
import type {
  AdminApiDeliveryItem,
  AdminApiNotifyReaders,
  AdminApiNotifySubscriptionItem,
  AdminApiNotifyTopic,
  AdminApiNotifyWriters,
} from "../contract/index.js";
import { badRequest } from "../errors.js";
import { orBadRequest, requireService, sliceOf, truncate, type AdminApiBackendContext } from "./context.js";

const log = getLogger("admin-api");

export function createNotifyBackend(
  ctx: AdminApiBackendContext,
): AdminApiNotifyReaders & AdminApiNotifyWriters {
  const { deps, entities, audit, requireGroupModerator, requireGlobalSuperAdmin } =
    ctx;

  const deliveryItem = (row: NotificationDelivery): AdminApiDeliveryItem => ({
    groupId: row.groupId,
    group: entities.group(row.groupId),
    requestId: row.requestId,
    userId: row.userId,
    recipient: entities.user(row.userId),
    status: row.status,
    detail: row.detail,
    createdAt: row.createdAt.toISOString(),
  });

  const requireNotifications = (): NotificationService =>
    requireService(
      deps.notifications,
      "推送服务未启用（内存模式 / 只读巡检）。",
    );

  /** 一条订阅 + 「现在的角色还够不够门槛」（判据与推送同一份）。 */
  const subscriptionItem = (
    notifications: NotificationService,
    row: ReturnType<NotificationService["listSubscriptions"]>[number],
  ): AdminApiNotifySubscriptionItem => {
    const reach = notifications.checkTopicReach(row.userId, row.topic, row.scope);
    return {
      userId: row.userId,
      user: entities.user(row.userId),
      topic: row.topic,
      topicLabel: NOTIFY_TOPIC_META[row.topic].label,
      ...(row.scope === NOTIFY_SCOPE_ALL
        ? { scope: "all" }
        : {
            scope: "group",
            groupId: row.scope,
            group: entities.group(row.scope),
          }),
      eligible: reach.ok,
      reason: reach.reason,
    };
  };

  /** 话题视图（含当前门槛与订阅计数）：`/api/notify/topics` 与写端点返回体共用。 */
  const notifyTopicViews = async (): Promise<AdminApiNotifyTopic[]> =>
    buildNotifyTopicViews(
      (await deps.notificationSubscriptions?.findAll()) ?? [],
      (topic) => deps.notifications?.topicLevel(topic) ?? 0,
    );

  /** 符合条件的投递记录（新 → 旧）。 */
  const selectDeliveries = async (options: {
    group?: string | undefined;
    status?: string | undefined;
  }): Promise<NotificationDelivery[]> => {
    const repository = requireService(
      deps.notificationDeliveries,
      "投递记录数据源不可用（只读巡检模式 / 缺少数据库）。",
    );
    const rows =
      deps.notifications?.deliverySnapshot() ?? (await repository.findAll());
    return rows
      .filter(
        (row) =>
          (options.group === undefined || row.groupId === options.group) &&
          (options.status === undefined || row.status === options.status),
      )
      .sort(
        (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
      );
  };

  return {
    notifyTopics: notifyTopicViews,

    deliveries: async (options) =>
      (await selectDeliveries(options)).map(deliveryItem),

    deliveryPage: async (options, range) => {
      const rows = await selectDeliveries(options);
      return {
        ...sliceOf(rows, range, deliveryItem),
        counts: countByStatus(rows),
      };
    },

    /**
     * 订阅关系只读（平台超管 240）：谁订了哪些话题、订的哪个范围、现在够不够门槛。
     *
     * 数据源是**推送服务的内存订阅表**（权威），不是 `notification_subscriptions` 原始行 ——
     * 只有服务里才有「现在的角色还够不够」这份判据（`checkTopicReach`，与推送同一份）。
     * 因此只读巡检模式（没有推送服务）回 503。
     */
    notifySubscriptions: async (options) => {
      const notifications = requireNotifications();
      const topic =
        options.topic === undefined ? undefined : requireTopic(options.topic);
      const userId =
        options.userId === undefined
          ? undefined
          : (deps.identityMap?.resolveUserId(options.userId) ?? options.userId);
      const rows = notifications.listSubscriptions();
      const items = rows
        .filter(
          (row) =>
            (topic === undefined || row.topic === topic) &&
            (options.group === undefined || row.scope === options.group) &&
            (userId === undefined || row.userId === userId),
        )
        .map((row) => subscriptionItem(notifications, row))
        .filter((item) => options.ineligibleOnly !== true || !item.eligible);
      return {
        items,
        total: items.length,
        // 计数始终按**全部**订阅行算（不受筛选影响）：它对应话题表那一列
        counts: buildNotifyTopicViews(
          rows.map((row) => ({
            userId: row.userId,
            scope: `${row.topic}:${row.scope}`,
          })),
          (channel) => notifications.topicLevel(channel),
        ),
      };
    },

    setNotifyLevel: async (input) => {
      requireGlobalSuperAdmin(input.actorId, "修改话题门槛");
      const notifications = requireNotifications();
      requireService(
        deps.notifyTopics,
        "通知话题门槛存储不可用（内存模式 / 只读巡检）：无法修改门槛。",
      );
      const topic = requireTopic(input.topic.trim());
      const before = notifications.topicLevel(topic);
      // 数值范围由领域服务判定（与指令层同一套错误文案）
      orBadRequest(() => notifications.setTopicLevel(topic, input.level));
      const after = notifications.topicLevel(topic);
      const message = `已把「${NOTIFY_TOPIC_META[topic].label}」的门槛从 ${describeNotifyLevel(before)} 改为 ${describeNotifyLevel(after)}。`;
      audit({
        actorId: input.actorId,
        action: "admin_api:notify_level",
        reason: `话题=${topic} ${before} → ${after}`,
      });
      log.info("admin api set notify level", {
        topic,
        actorId: input.actorId,
        before,
        after,
      });
      return { topics: await notifyTopicViews(), message };
    },

    resetNotifyLevels: async (actorId) => {
      requireGlobalSuperAdmin(actorId, "恢复话题门槛");
      const notifications = requireNotifications();
      notifications.resetTopicLevels();
      audit({
        actorId,
        action: "admin_api:notify_level_reset",
        reason: "所有话题门槛恢复默认",
      });
      log.info("admin api reset notify levels", { actorId });
      return {
        topics: await notifyTopicViews(),
        message: "所有话题门槛已恢复默认。",
      };
    },

    sendNotifyTest: async (input) => {
      const notifications = requireNotifications();
      if (input.groupId !== undefined) {
        requireGroupModerator(input.userId, input.groupId, "使用该群发送测试卡片");
      }
      const result = await notifications.sendTestCard(
        input.userId,
        input.groupId,
      );
      audit({
        groupId: input.groupId ?? "",
        actorId: input.userId,
        action: "admin_api:notify_test",
        ok: result.ok,
        reason: result.ok ? "发送测试卡片给自己" : `测试卡片发送失败：${truncate(result.text, 100)}`,
      });
      return {
        ok: result.ok,
        message: result.ok
          ? input.groupId
            ? `测试卡片已通过私信发送（示例群：${input.groupId}）。`
            : "测试卡片已通过私信发送。"
          : `测试卡片发送失败：${result.text}（请先私信机器人一次以建立会话）`,
      };
    },
  };
}

/** 按状态汇总，数量多的在前（一眼看「失败多少」）。 */
export function countByStatus(
  items: readonly { status: string }[],
): Array<{ status: string; count: number }> {
  const counts = new Map<string, number>();
  for (const { status } of items) {
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([status, count]) => ({ status, count }))
    .sort((left, right) => right.count - left.count);
}

/**
 * 话题订阅计数（`/api/notify/topics`）。
 *
 * 与只读巡检模式共用同一份实现，避免两处口径漂移；计数口径：`<话题>:__all__`
 * 记一行「全部群」，其余同前缀行按群计数。
 */
export function buildNotifyTopicViews(
  rows: readonly { userId: string; scope: string }[],
  /** 当前生效门槛（`NotificationService.topicLevel`）；不传就只回默认值。 */
  levelOf?: ((topic: NotifyChannel) => number) | undefined,
): AdminApiNotifyTopic[] {
  return Object.entries(NOTIFY_TOPIC_META).map(([topic, meta]) => {
    const prefix = `${topic}:`;
    let allScope = 0;
    let groupScopes = 0;
    for (const row of rows) {
      if (!row.scope.startsWith(prefix)) {
        continue;
      }
      if (row.scope === `${prefix}__all__`) {
        allScope += 1;
      } else {
        groupScopes += 1;
      }
    }
    return {
      topic,
      label: meta.label,
      hint: meta.hint,
      defaultLevel: meta.defaultLevel,
      level: levelOf ? levelOf(topic as NotifyChannel) : meta.defaultLevel,
      allScope,
      groupScopes,
    };
  });
}

/** 已知话题名；认不出来回 400 并列出可用项。 */
function requireTopic(value: string): NotifyChannel {
  const topic = NOTIFY_CHANNELS.find((channel) => channel === value);
  if (topic === undefined) {
    throw badRequest(
      `未知话题：${value}。可用：${NOTIFY_CHANNELS.join(" / ")}`,
    );
  }
  return topic;
}

/** 门槛数值的人话（与指令层 `/notify level` 的展示口径一致：`-1` = 不限）。 */
function describeNotifyLevel(level: number): string {
  return level <= 0 ? "不限" : `门槛 ${level}`;
}
