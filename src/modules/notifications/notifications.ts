import { RichMessageSender, type RichMessage } from "../../bot/richMessages.js";
import { WriteQueue } from "../../infra/db/writeQueue.js";
import type { QQOfficialAPI } from "../../infra/qq/qqOfficial.js";
import { getLogger } from "../../kernel/logger.js";
import { utcNow } from "../../kernel/models.js";
import type { DisplayNameService } from "../identity/displayNames.js";
import type { IdentityMapService } from "../identity/identityMap.js";
import type { JoinRuleEvaluator } from "../join/joinRules.js";
import type { MemberChangeService } from "../join/memberChanges.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { GroupConfigStore } from "../rules/groupConfig.js";
import {
  JoinRequestNotifier,
  type JoinRequestPush,
  type NotificationPushResult,
  type NotificationTestResult,
} from "./joinRequestNotifier.js";
import { NotificationAudience } from "./notificationAudience.js";
import {
  CardDelivery,
  NotificationDeliveryLog,
  withUnsubscribeRow,
} from "./notificationDelivery.js";
import type {
  NotificationDelivery,
  NotificationDeliveryRepository,
  NotificationSubscriptionRepository,
} from "./notificationRepository.js";
import {
  NotificationSubscriptions,
  type TopicSubscription,
} from "./notificationSubscriptions.js";
import {
  NOTIFY_SCOPE_ALL,
  NOTIFY_TOPIC_META,
  type NotifyChannel,
  type NotifyTopicLevelStore,
} from "./notifyTopics.js";
import { emptySummary, tallySummary, type PushSummary } from "./pushService.js";

const log = getLogger("notifications");

/** 模块对外的统一入口：外部只从这里引用，内部怎么拆文件与它们无关。 */
export type {
  JoinRequestPush,
  NotificationPushResult,
  NotificationTestResult,
} from "./joinRequestNotifier.js";
export { NOTIFY_CHANNELS, NOTIFY_SCOPE_ALL } from "./notifyTopics.js";
export type { NotifyChannel } from "./notifyTopics.js";

export interface NotificationServiceOptions {
  subscriptions?: NotificationSubscriptionRepository | undefined;
  deliveries?: NotificationDeliveryRepository | undefined;
  queue?: WriteQueue | undefined;
  identityMap?: IdentityMapService | undefined;
  /** 展示名解析（群号/QQ号/短码）；缺省时回退到绑定号或内部 id。 */
  display?: DisplayNameService | undefined;
  /** 用于在卡片里附带审核意见。 */
  configStore?: GroupConfigStore | undefined;
  joinRules?: JoinRuleEvaluator | undefined;
  /** 群成员进出记录：入群申请卡片据此提示「曾离开本群」。 */
  memberChanges?: MemberChangeService | undefined;
  /** 话题门槛（全局一套，存 `__default__`）；缺省时用内置默认门槛。 */
  notifyTopics?: NotifyTopicLevelStore | undefined;
  /** 自定义富消息发送器；缺省时用 api 现建一个。 */
  sender?: RichMessageSender | undefined;
  now?: (() => Date) | undefined;
}

/**
 * 通知中心：话题订阅 + 私信投递。
 *
 * 这里只做编排，具体职责在各自的文件里：
 * - `notificationSubscriptions.ts`：谁订了什么（持久化）；
 * - `notificationAudience.ts`：谁有资格订 / 收；
 * - `notificationDelivery.ts`：去重、退订按钮、发送与投递记录（重启后也不重复推送）；
 * - `joinRequestNotifier.ts`：入群申请推送与自检卡。
 */
export class NotificationService {
  private readonly subscriptions: NotificationSubscriptions;
  private readonly deliveryLog: NotificationDeliveryLog;
  private readonly audience: NotificationAudience;
  private readonly delivery: CardDelivery;
  private readonly joinRequests: JoinRequestNotifier;
  private readonly queue: WriteQueue | undefined;
  private readonly topicLevels: NotifyTopicLevelStore | undefined;
  private readonly sender: RichMessageSender;

  public constructor(
    api: QQOfficialAPI,
    permissions: PermissionService,
    options: NotificationServiceOptions = {},
  ) {
    const { identityMap } = options;
    this.queue =
      options.subscriptions || options.deliveries
        ? (options.queue ?? new WriteQueue())
        : undefined;
    this.topicLevels = options.notifyTopics;
    this.sender = options.sender ?? new RichMessageSender(api);
    this.subscriptions = new NotificationSubscriptions(
      options.subscriptions,
      this.queue,
    );
    this.deliveryLog = new NotificationDeliveryLog(
      options.deliveries,
      this.queue,
    );
    this.audience = new NotificationAudience({
      subscriptions: this.subscriptions,
      permissions,
      identityMap,
      topicLevels: this.topicLevels,
    });
    this.delivery = new CardDelivery({
      sender: this.sender,
      audience: this.audience,
      log: this.deliveryLog,
      now: options.now ?? utcNow,
    });
    this.joinRequests = new JoinRequestNotifier({
      sender: this.sender,
      audience: this.audience,
      delivery: this.delivery,
      permissions,
      identityMap,
      display: options.display,
      configStore: options.configStore,
      joinRules: options.joinRules,
      memberChanges: options.memberChanges,
    });
  }

  public async load(): Promise<void> {
    await this.subscriptions.load();
    await this.deliveryLog.load();
  }

  public async flush(): Promise<void> {
    await this.queue?.flush();
  }

  /** 诊断计数（`/status proc`）：订阅人数 / 投递记录数。 */
  public stats(): { subscribers: number; deliveries: number } {
    return {
      subscribers: this.subscriptions.userIds().length,
      deliveries: this.deliveryLog.size,
    };
  }

  /**
   * 全部投递记录（管理后台列表与报表用），免得每次打开页面都把整张表读一遍。
   *
   * 内存里没有完整数据时返回 `undefined`，调用方改读仓储。
   */
  public deliverySnapshot(): NotificationDelivery[] | undefined {
    return this.deliveryLog.snapshot();
  }

  /* ------------------------------ 发送通道 ------------------------------ */

  public get keyboardAvailable(): boolean {
    return this.sender.keyboardAvailable;
  }

  /** 指定目标是否还能用自定义按钮（私信卡片判据：群键盘被拒不该连累私信）。 */
  public keyboardAvailableFor(target: "user" | "group"): boolean {
    return this.sender.keyboardAvailableFor(target);
  }

  /**
   * 暴露富消息发送器（Markdown + 按钮 + 三级降级）。
   *
   * 与活动卡片共用同一条发送通道，避免同一进程里出现两个键盘降级状态
   * （一个被平台拒绝、另一个还在重试）。
   */
  public get richMessageSender(): RichMessageSender {
    return this.sender;
  }

  /**
   * 主动私信发一张任意卡片（`/whois` 这类**隐私结果**只走私信，不走群聊）。
   *
   * 返回 `ok=false` 时 `detail` 是失败原因（例如用户没和机器人私聊过、未开启主动消息）。
   */
  public async sendPrivateCard(
    userId: string,
    message: RichMessage,
  ): Promise<{ ok: boolean; detail: string }> {
    const { ok, detail } = await this.sender.sendToUser(userId, message);
    if (!ok) {
      log.warn("private card delivery failed", { userId, error: detail });
    }
    return { ok, detail };
  }

  /* ------------------------------ 订阅 ------------------------------ */

  public isSubscribed(
    userId: string,
    scope: string,
    channel: NotifyChannel = "join",
  ): boolean {
    return this.subscriptions.has(userId, channel, scope);
  }

  public listScopes(userId: string, channel: NotifyChannel = "join"): string[] {
    return this.subscriptions.scopesOf(userId, channel);
  }

  /** 全部订阅行（管理面**只看不改**：订阅是个人偏好，改仍在机器人里用 `/notify`）。 */
  public listSubscriptions(): TopicSubscription[] {
    return this.subscriptions.rows();
  }

  public subscribe(
    userId: string,
    scope: string,
    channel: NotifyChannel = "join",
  ): void {
    // 重新订阅 = 撤销之前的退订墓碑（默认开的话题才可能有墓碑）
    this.topicLevels?.clearOptOut(channel, userId);
    if (this.subscriptions.add(userId, channel, scope)) {
      log.info("notification subscribed", {
        userId,
        scope: `${channel}:${scope}`,
      });
    }
  }

  public unsubscribe(
    userId: string,
    scope: string,
    channel: NotifyChannel = "join",
  ): boolean {
    // 默认开的话题必须留退订墓碑：否则下次启动 `seedSuperAdminDefaults` 又把它种回来，等于退不掉
    if (scope === NOTIFY_SCOPE_ALL && this.audience.isPlatformTopic(channel)) {
      this.topicLevels?.markOptedOut(channel, userId);
    }
    const removed = this.subscriptions.remove(userId, channel, scope);
    if (removed) {
      log.info("notification unsubscribed", {
        userId,
        scope: `${channel}:${scope}`,
      });
    }
    return removed;
  }

  /**
   * 超管专属话题（当前门槛 >= 平台档下限）「默认开」：启动时给现有全局超管补订阅行。
   *
   * 幂等：已有的行不动；明确退订过的（有退订墓碑）不再种回。返回新增条数。
   */
  public seedSuperAdminDefaults(userIds: readonly string[]): number {
    let added = 0;
    for (const topic of this.audience.platformTopics()) {
      if (NOTIFY_TOPIC_META[topic].optIn === true) {
        continue;
      }
      for (const userId of userIds) {
        if (
          this.isSubscribed(userId, NOTIFY_SCOPE_ALL, topic) ||
          this.topicLevels?.isOptedOut(topic, userId) === true
        ) {
          continue;
        }
        this.subscribe(userId, NOTIFY_SCOPE_ALL, topic);
        added += 1;
      }
    }
    if (added > 0) {
      log.info("seeded super admin notification defaults", { added });
    }
    return added;
  }

  /* ------------------------------ 门槛与资格 ------------------------------ */

  /** 话题当前门槛（全局一套；通知中心展示用）。 */
  public topicLevel(topic: NotifyChannel): number {
    return this.audience.topicLevel(topic);
  }

  /**
   * 改某个话题的门槛（仅全局超管，通知中心子卡用）：立即对推送与订阅生效并落库。
   * 没装配门槛存储（例如纯内存测试）时抛错，避免「改了个寂寞」。
   */
  public setTopicLevel(topic: NotifyChannel, level: number): void {
    if (!this.topicLevels) {
      throw new Error("话题门槛存储未启用，无法修改门槛。");
    }
    this.topicLevels.setLevel(topic, level);
    log.info("notify topic level updated", { topic, level });
  }

  /** 恢复全部话题的内置默认门槛（通知中心「恢复默认」按钮）。 */
  public resetTopicLevels(): void {
    if (!this.topicLevels) {
      throw new Error("话题门槛存储未启用，无法恢复默认门槛。");
    }
    this.topicLevels.resetLevels();
    log.info("notify topic levels reset");
  }

  /** 订阅资格（与收件资格同一份门槛判据，见 `NotificationAudience`）。 */
  public checkTopicReach(
    userId: string,
    topic: NotifyChannel,
    scope: string,
  ): { ok: boolean; reason: string } {
    return this.audience.checkReach(userId, topic, scope);
  }

  /** 平台类话题（机器人入/退群、好友变动、未知事件…）的收件人。 */
  public topicSubscribers(topic: NotifyChannel): string[] {
    return this.audience.topicSubscribers(topic);
  }

  /** 订阅了该群（或「全部群」）且**有收件资格**的人。 */
  public subscribersFor(
    groupId: string,
    channel: NotifyChannel = "join",
  ): string[] {
    return this.audience.subscribersFor(groupId, channel);
  }

  /** 活动通知投递个人提醒类卡片时，也要按同一口径决定退订范围（H8-2）。 */
  public scopeForDelivery(
    userId: string,
    groupId: string,
    topic: NotifyChannel,
  ): string {
    return this.audience.scopeForDelivery(userId, groupId, topic);
  }

  /** 供其它投递路径（活动通知、启动报告）共用，保证所有通知卡都有同一个退订入口。 */
  public withUnsubscribeRow(
    card: RichMessage,
    topic: NotifyChannel,
    scope: string,
    /** 接收者：退订只作用于点击者自己，所以**不用**它做客户端可见性限制。 */
    _userId: string,
  ): RichMessage {
    return withUnsubscribeRow(card, topic, scope);
  }

  /* ------------------------------ 推送 ------------------------------ */

  /**
   * 给某个频道的订阅者逐个私信一张卡片（§B7/B8 复用）。
   *
   * - 每人每 key 只投一次（`dedupeId` 写进投递记录的 `request_id` 字段，重启后仍去重）；
   * - 失败也记录，避免反复重试刷屏；
   * - `cardFor(recipientId)` 让每张卡片能按接收者定制内容（例如只给超管的「拉黑全局」按钮）；
   *   卡片按钮**不做客户端可见性限制**（私信上会被误判「无权限操作」），权限在服务端校验。
   */
  public async pushToSubscribers(input: {
    groupId: string;
    channel: NotifyChannel;
    /** 去重 id，建议带频道前缀，例如 `punish:#ABC123`。 */
    dedupeId: string;
    /** 只推给这些人（缺省 = 该群该频道的全部订阅者；用于「值班轮转」只推一人）。 */
    recipients?: readonly string[] | undefined;
    cardFor: (recipientId: string) => RichMessage;
  }): Promise<PushSummary> {
    const { groupId, channel, dedupeId } = input;
    const fields = { groupId, channel, dedupeId };
    const recipients =
      input.recipients ?? this.audience.subscribersFor(groupId, channel);
    const summary = emptySummary(recipients.length);
    if (recipients.length === 0) {
      log.debug("no subscribers for push", fields);
      return summary;
    }
    for (const userId of recipients) {
      const outcome = await this.delivery.deliver({
        groupId,
        topic: channel,
        requestId: dedupeId,
        userId,
        card: input.cardFor(userId),
        fields,
      });
      tallySummary(summary, outcome);
    }
    log.info("subscriber push finished", { ...fields, ...summary });
    return summary;
  }

  /** 推送一条入群申请（发送失败不抛错：申请本身仍在 `/pending` 里）。 */
  public async notifyJoinRequest(
    push: JoinRequestPush,
  ): Promise<NotificationPushResult> {
    return this.joinRequests.notify(push);
  }

  /** `/notify test`：给自己发一张测试卡片，验证推送通道与按钮。 */
  public async sendTestCard(
    userId: string,
    preferredGroupId?: string,
  ): Promise<NotificationTestResult> {
    return this.joinRequests.sendTest(userId, preferredGroupId);
  }

  /** 删除早于 cutoff 的投递记录，返回删除条数。 */
  public async pruneDeliveredOlderThan(cutoff: Date): Promise<number> {
    return this.deliveryLog.prune(cutoff);
  }
}
