import type { WriteQueue } from "../../infra/db/writeQueue.js";
import type { NotificationSubscriptionRepository } from "./notificationRepository.js";
import { isNotifyChannel, type NotifyChannel } from "./notifyTopics.js";

export interface TopicSubscription {
  userId: string;
  topic: NotifyChannel;
  /** **业务范围**：`__all__` 或某个群。 */
  scope: string;
}

/**
 * 订阅表：谁订了哪个话题的哪个范围（内存为准 + 写穿透）。
 *
 * 存储键是 `话题:范围`，编码 / 解码只在这里发生；资格判定不归它管（见 `notificationAudience.ts`）。
 */
export class NotificationSubscriptions {
  /** 用户 → 存储键集合；没有订阅的用户不留空集合。 */
  private readonly byUser = new Map<string, Set<string>>();

  public constructor(
    private readonly repository: NotificationSubscriptionRepository | undefined,
    private readonly queue: WriteQueue | undefined,
  ) {}

  public async load(): Promise<void> {
    const rows = (await this.repository?.findAll()) ?? [];
    this.byUser.clear();
    for (const { userId, scope } of rows) {
      this.keysOf(userId).add(scope);
    }
  }

  public has(userId: string, topic: NotifyChannel, scope: string): boolean {
    return this.byUser.get(userId)?.has(storageKey(topic, scope)) ?? false;
  }

  /** 新增一条订阅；已经有了返回 false（不重复落库）。 */
  public add(userId: string, topic: NotifyChannel, scope: string): boolean {
    const key = storageKey(topic, scope);
    const keys = this.keysOf(userId);
    if (keys.has(key)) {
      return false;
    }
    keys.add(key);
    const repository = this.repository;
    if (repository) {
      this.queue?.enqueue("notification.subscription.save", () =>
        repository.save({ userId, scope: key }),
      );
    }
    return true;
  }

  /** 删掉一条订阅；本来就没有返回 false。 */
  public remove(userId: string, topic: NotifyChannel, scope: string): boolean {
    const key = storageKey(topic, scope);
    const keys = this.byUser.get(userId);
    if (!keys?.delete(key)) {
      return false;
    }
    if (keys.size === 0) {
      this.byUser.delete(userId);
    }
    const repository = this.repository;
    if (repository) {
      this.queue?.enqueue("notification.subscription.remove", () =>
        repository.remove(userId, key),
      );
    }
    return true;
  }

  /** 该用户在某个话题下订了哪些范围。 */
  public scopesOf(userId: string, topic: NotifyChannel): string[] {
    const prefix = storageKey(topic, "");
    return [...(this.byUser.get(userId) ?? [])]
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length))
      .sort();
  }

  /** 至少有一条订阅的用户。 */
  public userIds(): string[] {
    return [...this.byUser.keys()];
  }

  /**
   * 全部订阅行，按 话题 → 用户 → 范围 排序（列表分页不会跳）。
   *
   * 前缀不是已知话题的坏行直接跳过（宁可少显示，也不瞎猜话题）。
   */
  public rows(): TopicSubscription[] {
    const rows: TopicSubscription[] = [];
    for (const [userId, keys] of this.byUser) {
      for (const key of keys) {
        const separator = key.indexOf(":");
        const topic = key.slice(0, Math.max(0, separator));
        if (isNotifyChannel(topic)) {
          rows.push({ userId, topic, scope: key.slice(separator + 1) });
        }
      }
    }
    return rows.sort(
      (left, right) =>
        left.topic.localeCompare(right.topic) ||
        left.userId.localeCompare(right.userId) ||
        left.scope.localeCompare(right.scope),
    );
  }

  private keysOf(userId: string): Set<string> {
    let keys = this.byUser.get(userId);
    if (!keys) {
      keys = new Set();
      this.byUser.set(userId, keys);
    }
    return keys;
  }
}

/** 业务范围 → 存储键（所有话题都带前缀）。 */
function storageKey(topic: NotifyChannel, scope: string): string {
  return `${topic}:${scope}`;
}
