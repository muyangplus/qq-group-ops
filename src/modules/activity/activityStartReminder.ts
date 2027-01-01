import { formatError } from "../../kernel/errors.js";
import { ActivityStatus } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import { escapeCardText, renderCard } from "../../bot/cardTemplate.js";
import type { Activity, ActivityService } from "./activity.js";
import { activityButton, code as codeOf, formatMonthDayTime } from "./activityCardsCore.js";
import { renderStartReminderCard } from "./activityMemberCards.js";
import type { ActivityNotificationService } from "./activityNotifications.js";

const log = getLogger("activity-start-reminder");

const MINUTE_MS = 60_000;

export interface ActivityStartReminderOptions {
  activity: ActivityService;
  notifications: ActivityNotificationService;
  /** 卡片上活动群的写法。 */
  groupLabel: (activity: Activity) => string;
  /** 现在能不能发消息（停机静默时不能）；发送途中也会逐条再问。 */
  canSend: () => boolean;
  now?: () => Date;
}

/**
 * 活动开始前私信已报名的人（ADR-0098）。
 *
 * 每轮扫描找出「已到提醒时间、还没开始」的活动，给还没收到这次提醒的人各发一条。
 * 谁收到过记在 `activity_notifications`，所以重启后只补没发到的；开始时间改过就按新时间重新算。
 */
export class ActivityStartReminderService {
  private readonly now: () => Date;
  /** 正在发的活动：几百人要排队发几分钟，下一轮扫描不能重复开始。 */
  private readonly running = new Map<string, Promise<void>>();

  public constructor(private readonly options: ActivityStartReminderOptions) {
    this.now = options.now ?? (() => new Date());
  }

  /** 扫一轮。发送在后台进行，不占住扫描（否则其它周期任务要等它发完）。 */
  public scan(): void {
    for (const activity of this.options.activity.listActivitiesWithStartReminder()) {
      const { activityId } = activity;
      if (this.running.has(activityId) || this.recipients(activity).length === 0) {
        continue;
      }
      const work = this.remind(activity)
        .catch((error: unknown) => {
          log.warn("activity start reminder failed", {
            activityId,
            error: formatError(error),
          });
        })
        .finally(() => this.running.delete(activityId));
      this.running.set(activityId, work);
    }
  }

  /** 等正在发的都发完（测试用）。 */
  public async settled(): Promise<void> {
    await Promise.all(this.running.values());
  }

  /** 这一刻该提醒、还没提醒过的人；没到时间或不该发时为空。 */
  private recipients(activity: Activity): string[] {
    const since = this.dueSince(activity);
    if (since === undefined) {
      return [];
    }
    return this.options.activity
      .listRegistrations(activity.activityId)
      .filter(
        ({ userId, createdAt }) =>
          // 到了提醒时间之后才报名的人刚看过开始时间，不再提醒
          createdAt < since &&
          !this.options.notifications.isStartReminded(activity.activityId, userId, since),
      )
      .map(({ userId }) => userId);
  }

  /** 这次提醒从什么时候算起；现在不该提醒时返回 `undefined`。 */
  private dueSince(activity: Activity): Date | undefined {
    const { startAt, startAtSetAt, remindBeforeMinutes, status } = activity;
    // 「已结束报名」的活动照样要开始，所以照常提醒
    if (
      startAt === undefined ||
      remindBeforeMinutes === undefined ||
      status === ActivityStatus.Draft ||
      status === ActivityStatus.Cancelled
    ) {
      return undefined;
    }
    const due = new Date(startAt.getTime() - remindBeforeMinutes * MINUTE_MS);
    const now = this.now();
    if (now < due || now >= startAt) {
      return undefined;
    }
    return startAtSetAt !== undefined && startAtSetAt > due ? startAtSetAt : due;
  }

  private async remind(activity: Activity): Promise<void> {
    const { activity: activities, notifications, canSend, groupLabel } = this.options;
    const { activityId, startAt } = activity;
    const since = this.dueSince(activity);
    if (since === undefined) {
      return;
    }
    const result = await notifications.remindStart({
      activityId,
      userIds: this.recipients(activity),
      since,
      card: renderStartReminderCard(activity, groupLabel(activity)),
      wanted: (userId) => {
        const current = activities.getActivity(activityId);
        return (
          canSend() &&
          current.startAt?.getTime() === startAt?.getTime() &&
          this.dueSince(current) !== undefined &&
          activities.findRegistration(activityId, userId) !== undefined
        );
      },
    });
    log.info("activity start reminder finished", { activityId, ...result });
    if (result.sent + result.failed > 0) {
      await notifications.reportToCreator(
        activity.createdBy,
        reportCard(activity, result),
      );
    }
  }
}

function reportCard(activity: Activity, { sent, failed }: { sent: number; failed: number }) {
  return renderCard({
    title: "开始提醒已发",
    lines: [
      `**活动**：${escapeCardText(activity.title)}（${codeOf(activity)}）`,
      ...(activity.startAt ? [`**开始**：${formatMonthDayTime(activity.startAt)}`] : []),
      `**已私信**：${sent} 人`,
      ...(failed > 0
        ? [`**发送失败**：${failed} 人，可能未与机器人私聊过，或已关闭主动消息。建议在群内另行通知。`]
        : []),
    ],
    rows: [[activityButton("signups", "报名名单", "signups", codeOf(activity), 1)]],
  });
}
