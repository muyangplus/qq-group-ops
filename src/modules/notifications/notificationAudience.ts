import { PLATFORM_LEVEL_MIN } from "../../kernel/enums.js";
import type { IdentityMapService } from "../identity/identityMap.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { NotificationSubscriptions } from "./notificationSubscriptions.js";
import {
  meetsNotifyLevel,
  NOTIFY_CHANNELS,
  NOTIFY_SCOPE_ALL,
  NOTIFY_TOPIC_META,
  type NotifyChannel,
  type NotifyTopicLevelStore,
} from "./notifyTopics.js";

export interface NotificationAudienceOptions {
  subscriptions: NotificationSubscriptions;
  permissions: PermissionService;
  /** 没有身份库时一律按「已绑定」处理，保持测试与单机用法可用。 */
  identityMap: IdentityMapService | undefined;
  /** 话题门槛存储；缺省时用内置默认门槛。 */
  topicLevels: NotifyTopicLevelStore | undefined;
}

/**
 * 「谁该收到这个话题」：订阅资格与收件资格。
 *
 * 两者共用同一份门槛判据（`meetsNotifyLevel`），避免「订阅成功却永远收不到」；
 * 差别只在范围：订阅按用户点的范围判，推送始终按**具体群**判（历史行为）。
 */
export class NotificationAudience {
  public constructor(private readonly options: NotificationAudienceOptions) {}

  /** 话题当前门槛（全局一套）。 */
  public topicLevel(topic: NotifyChannel): number {
    return (
      this.options.topicLevels?.levelOf(topic) ??
      NOTIFY_TOPIC_META[topic].defaultLevel
    );
  }

  /** 平台档话题：只看全局角色、与具体群无关，且对全局超管默认开。 */
  public isPlatformTopic(topic: NotifyChannel): boolean {
    return this.topicLevel(topic) >= PLATFORM_LEVEL_MIN;
  }

  public platformTopics(): NotifyChannel[] {
    return NOTIFY_CHANNELS.filter((topic) => this.isPlatformTopic(topic));
  }

  /**
   * 订阅资格。`scope` 是用户点的范围：具体群按该群折算判定；
   * 「全部群」按「全局超管，或至少在某个群达到该档」判定。
   */
  public checkReach(
    userId: string,
    topic: NotifyChannel,
    scope: string,
  ): { ok: boolean; reason: string } {
    if (!this.meetsLevel(userId, topic, scope)) {
      return {
        ok: false,
        reason: reachReason(topic, scope, this.isPlatformTopic(topic)),
      };
    }
    if (scope === NOTIFY_SCOPE_ALL && !this.meetsBinding(userId, topic)) {
      return {
        ok: false,
        reason: "订阅「全部群」的活动通知需要先绑定 QQ 号（/bind）。",
      };
    }
    return { ok: true, reason: "" };
  }

  /** 平台类话题的收件人：只看「全部群」这一个范围（事件可能根本没有群号）。 */
  public topicSubscribers(topic: NotifyChannel): string[] {
    const { subscriptions } = this.options;
    return subscriptions
      .userIds()
      .filter(
        (userId) =>
          subscriptions.has(userId, topic, NOTIFY_SCOPE_ALL) &&
          this.checkReach(userId, topic, NOTIFY_SCOPE_ALL).ok,
      )
      .sort();
  }

  /** 订阅了该群（或「全部群」）且**有收件资格**的人。 */
  public subscribersFor(groupId: string, topic: NotifyChannel): string[] {
    const { subscriptions } = this.options;
    return subscriptions
      .userIds()
      .filter((userId) => {
        const viaAll = subscriptions.has(userId, topic, NOTIFY_SCOPE_ALL);
        return (
          (viaAll || subscriptions.has(userId, topic, groupId)) &&
          this.meetsLevel(userId, topic, groupId) &&
          (!viaAll || this.meetsBinding(userId, topic))
        );
      })
      .sort();
  }

  /** 这张卡实际是通过哪个范围投给该用户的（卡上的「取消订阅」要退掉真正生效的那一条）。 */
  public scopeForDelivery(
    userId: string,
    groupId: string,
    topic: NotifyChannel,
  ): string {
    return this.options.subscriptions.has(userId, topic, NOTIFY_SCOPE_ALL)
      ? NOTIFY_SCOPE_ALL
      : groupId;
  }

  private meetsLevel(
    userId: string,
    topic: NotifyChannel,
    scope: string,
  ): boolean {
    return meetsNotifyLevel(
      this.options.permissions,
      userId,
      this.topicLevel(topic),
      scope,
    );
  }

  /** 历史口径：活动通知订阅「全部群」时要求已绑定 QQ 号。 */
  private meetsBinding(userId: string, topic: NotifyChannel): boolean {
    const { identityMap } = this.options;
    return (
      NOTIFY_TOPIC_META[topic].requiresBindingForAll !== true ||
      identityMap === undefined ||
      identityMap.getQq(userId) !== undefined
    );
  }
}

/** 订阅被拒时给人看的原因（门槛本身由 `meetsNotifyLevel` 判定）。 */
function reachReason(
  topic: NotifyChannel,
  scope: string,
  platformTopic: boolean,
): string {
  if (topic === "join") {
    return "权限不足：入群申请推送只发给群管理员及以上。";
  }
  if (topic === "punish") {
    return "权限不足：处罚与申诉推送只发给审核员及以上。";
  }
  if (platformTopic) {
    return "权限不足：该通知只发给全局超级管理员。";
  }
  if (scope === NOTIFY_SCOPE_ALL) {
    return "权限不足：订阅「全部群」需要你是全局超管，或至少在某个群达到该档位。";
  }
  return "权限不足：你在此群的权限不够接收该通知。";
}
