import { getLogger } from "../../kernel/logger.js";
import { utcNow } from "../../kernel/models.js";
import type { ActivityService } from "../activity/activity.js";
import type { DisplayNameService } from "../identity/displayNames.js";
import type { JoinAuditService } from "../join/joinAudit.js";
import {
  NOTIFY_SCOPE_ALL,
  type NotificationService,
  type NotifyChannel,
} from "../notifications/notifications.js";
import type { AppealService } from "../sanctions/appeals.js";
import type { PunishmentService } from "../sanctions/punishments.js";
import { digestCard, type DigestGroup } from "./digestCard.js";
import { countByGroup } from "./digestCounts.js";
import { dueDigests, type DigestPeriod, type DueDigest } from "./digestSchedule.js";

const log = getLogger("digest");

const TOPIC_OF: Readonly<Record<DigestPeriod, NotifyChannel>> = {
  daily: "daily_digest",
  weekly: "weekly_digest",
};

export interface DigestServiceOptions {
  notifications: Pick<
    NotificationService,
    "subscribersFor" | "isSubscribed" | "pushToSubscribers"
  >;
  joinAudit: Pick<JoinAuditService, "listPending">;
  appeals: Pick<AppealService, "listPending">;
  punishments: Pick<PunishmentService, "listAll">;
  activity: Pick<ActivityService, "listAllActivities" | "listRegistrations">;
  display: Pick<DisplayNameService, "group">;
  /** 几点发（0–23，展示时区）。 */
  hour: () => number;
  now?: (() => Date) | undefined;
}

/**
 * 每日 / 每周小结：到点私信订阅了的管理员。
 *
 * - 只统计收件人够得着的群（与其它通知同一份门槛判据）；
 * - 一条都没有就不发；
 * - 去重记在投递记录里，重启不会重发。
 */
export class DigestService {
  /** 本进程已经处理过的时段：发送窗口内新来的事不再触发一次。 */
  private readonly finished = new Set<string>();

  public constructor(private readonly options: DigestServiceOptions) {}

  /** 返回这一轮发出去的张数。 */
  public async runOnce(): Promise<number> {
    const now = (this.options.now ?? utcNow)();
    let sent = 0;
    for (const due of dueDigests(now, this.options.hour())) {
      if (this.finished.has(due.dedupeId)) {
        continue;
      }
      sent += await this.send(due);
      this.finished.add(due.dedupeId);
    }
    return sent;
  }

  private async send(due: DueDigest): Promise<number> {
    const { notifications } = this.options;
    let sent = 0;
    for (const { userId, scope, groups } of this.plan(due)) {
      const summary = await notifications.pushToSubscribers({
        groupId: scope,
        channel: TOPIC_OF[due.period],
        dedupeId: due.dedupeId,
        recipients: [userId],
        cardFor: () => digestCard(due, groups),
      });
      sent += summary.sent;
    }
    if (sent > 0) {
      log.info("digest sent", { dedupeId: due.dedupeId, sent });
    }
    return sent;
  }

  /** 订了「全部」的人合成一张；只订了某几个群的，每个群一张（退订按钮才能退对）。 */
  private plan(
    due: DueDigest,
  ): Array<{ userId: string; scope: string; groups: DigestGroup[] }> {
    const { notifications, display } = this.options;
    const topic = TOPIC_OF[due.period];
    const cards = new Map<
      string,
      { userId: string; scope: string; groups: DigestGroup[] }
    >();
    for (const [groupId, counts] of this.counts(due)) {
      const group = { groupId, label: display.group(groupId), counts };
      for (const userId of notifications.subscribersFor(groupId, topic)) {
        const scope = notifications.isSubscribed(userId, NOTIFY_SCOPE_ALL, topic)
          ? NOTIFY_SCOPE_ALL
          : groupId;
        const key = `${userId}\u0000${scope}`;
        const card = cards.get(key) ?? { userId, scope, groups: [] };
        card.groups.push(group);
        cards.set(key, card);
      }
    }
    return [...cards.values()];
  }

  private counts(due: DueDigest): ReturnType<typeof countByGroup> {
    const { joinAudit, appeals, punishments, activity } = this.options;
    return countByGroup(
      {
        pendingJoins: joinAudit.listPending(),
        pendingAppeals: appeals.listPending(),
        punishments: punishments.listAll(),
        registrations: activity
          .listAllActivities()
          .flatMap(({ activityId }) => activity.listRegistrations(activityId)),
      },
      due.range,
    );
  }
}
