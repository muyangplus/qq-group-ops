import { encodeCallback } from "../../bot/callbackData.js";
import { appendKeyboardRow } from "../../bot/cardTemplate.js";
import type { RichMessage, RichMessageSender } from "../../bot/richMessages.js";
import type { WriteQueue } from "../../infra/db/writeQueue.js";
import { NotificationDeliveryStatus } from "../../kernel/enums.js";
import type { NotificationAudience } from "./notificationAudience.js";
import type {
  NotificationDelivery,
  NotificationDeliveryRepository,
} from "./notificationRepository.js";
import type { NotifyChannel } from "./notifyTopics.js";
import { PushService, type PushOutcome, type PushStore } from "./pushService.js";

type DeliveryId = Pick<NotificationDelivery, "groupId" | "requestId" | "userId">;

function deliveryKey({ groupId, requestId, userId }: DeliveryId): string {
  return `${groupId}\u0000${requestId}\u0000${userId}`;
}

/** 投递记录（内存为准 + 写穿透）：去重依据，重启后仍然有效。 */
export class NotificationDeliveryLog implements PushStore<NotificationDelivery> {
  private readonly records = new Map<string, NotificationDelivery>();
  private loaded = false;

  public constructor(
    private readonly repository: NotificationDeliveryRepository | undefined,
    private readonly queue: WriteQueue | undefined,
  ) {}

  public get size(): number {
    return this.records.size;
  }

  public async load(): Promise<void> {
    const deliveries = (await this.repository?.findAll()) ?? [];
    this.records.clear();
    for (const delivery of deliveries) {
      this.records.set(deliveryKey(delivery), delivery);
    }
    this.loaded = this.repository !== undefined;
  }

  /** 全部投递记录；还没从库里载入（或没有持久化）时返回 `undefined`，由调用方改读仓储。 */
  public snapshot(): NotificationDelivery[] | undefined {
    return this.loaded ? [...this.records.values()] : undefined;
  }

  public has(key: string): boolean {
    return this.records.has(key);
  }

  /** 这类推送没有每日封顶。 */
  public countSince(): number {
    return 0;
  }

  public record(key: string, delivery: NotificationDelivery): void {
    this.records.set(key, delivery);
    const repository = this.repository;
    if (repository) {
      this.queue?.enqueue("notification.delivery.save", () =>
        repository.save(delivery),
      );
    }
  }

  /** 删除早于 cutoff 的记录，返回删除条数。 */
  public prune(cutoff: Date): number {
    let removed = 0;
    for (const [key, delivery] of this.records) {
      if (delivery.createdAt < cutoff) {
        this.records.delete(key);
        removed += 1;
      }
    }
    const repository = this.repository;
    if (removed > 0 && repository) {
      this.queue?.enqueue("notification.delivery.prune", () =>
        repository.deleteOlderThan(cutoff),
      );
    }
    return removed;
  }
}

export interface CardDeliveryInput {
  groupId: string;
  topic: NotifyChannel;
  /** 去重 id（入群申请 id，或带话题前缀的业务 id）。 */
  requestId: string;
  userId: string;
  card: RichMessage;
  /** 日志附加上下文。 */
  fields: Record<string, unknown>;
}

export interface CardDeliveryOptions {
  sender: RichMessageSender;
  audience: NotificationAudience;
  log: NotificationDeliveryLog;
  now: () => Date;
}

/**
 * 私信投递一张话题卡片：补退订按钮 → 去重 → 发送 → 记录。
 *
 * 同一 (群, 去重 id, 用户) 只投一次；**失败也记录**，避免反复重试刷屏。
 */
export class CardDelivery {
  private readonly push: PushService<NotificationDelivery>;

  public constructor(private readonly options: CardDeliveryOptions) {
    this.push = new PushService({
      store: options.log,
      now: options.now,
      label: "notification",
      recordOnFailure: true,
    });
  }

  public async deliver(input: CardDeliveryInput): Promise<PushOutcome> {
    const { sender, audience } = this.options;
    const { groupId, requestId, userId, topic } = input;
    const card = withUnsubscribeRow(
      input.card,
      topic,
      audience.scopeForDelivery(userId, groupId, topic),
    );
    return this.push.deliver({
      key: deliveryKey({ groupId, requestId, userId }),
      userId,
      fields: input.fields,
      send: () => sender.sendToUser(userId, card),
      entry: (createdAt, sent) => ({
        groupId,
        requestId,
        userId,
        status:
          sent.status === "sent"
            ? NotificationDeliveryStatus.Sent
            : NotificationDeliveryStatus.Failed,
        detail: sent.detail,
        createdAt,
      }),
    });
  }
}

/**
 * 推送卡底部补一行「取消订阅」。
 *
 * ⚠️ **不写** `permission.specifyUserIds`：1:1 私信卡片上客户端会把它误判成
 * 「无权限操作」（真机：全局超管点自己收到的卡也一样）。退订本身只作用于点击者自己
 * （回调里用事件里的 `userId`），不存在越权可能，所以客户端不需要做可见性限制。
 *
 * 追加不进去（键盘已满 5 行）时原样返回：宁可少一个按钮，也不能让整张通知卡发不出去。
 */
export function withUnsubscribeRow(
  card: RichMessage,
  topic: NotifyChannel,
  scope: string,
): RichMessage {
  return appendKeyboardRow(card, [
    {
      id: "notifyUnsub",
      label: "取消订阅",
      callbackData: encodeCallback("notify", "unsub", topic, scope),
      unsupportTips: "当前 QQ 版本不支持按钮，可在 /notify 里取消订阅",
    },
  ]);
}
