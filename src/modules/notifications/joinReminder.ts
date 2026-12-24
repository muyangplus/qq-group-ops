import { renderCard } from "../../bot/cardTemplate.js";
import { viewButton } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { WriteQueue } from "../../infra/db/writeQueue.js";
import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";
import { displayClock, formatDisplayTime } from "../../kernel/timeFormat.js";
import type { DisplayNameService } from "../identity/displayNames.js";
import type { JoinAuditService, JoinRequest } from "../join/joinAudit.js";
import type { JoinRequestSyncService } from "../join/joinAuditSync.js";
import type { GroupConfigStore } from "../rules/groupConfig.js";
import type { GroupSettingsRepository } from "../rules/groupSettingsRepository.js";
import type { NotificationService } from "./notifications.js";

const log = getLogger("join-reminder");

/** `group_settings` 里记「提醒到哪条、什么时候提醒的」的键。 */
export const JOIN_REMINDER_KEY = "joinReminder";

const HOUR_MS = 60 * 60 * 1_000;
/** 同一个群两次提醒至少隔这么久；期间新超时的攒到下一张。 */
const MIN_GAP_MS = HOUR_MS;
/** 这个钟点之外不发（展示时区），攒到早上。 */
const DAY_START_HOUR = 8;
const DAY_END_HOUR = 23;

interface ReminderState {
  /** 这个时间及以前提交的申请都提醒过了。 */
  through: number;
  sentAt: number;
}

export interface JoinReminderOptions {
  joinAudit: Pick<JoinAuditService, "listPending" | "pending">;
  joinSync: Pick<JoinRequestSyncService, "syncGroup">;
  configStore: Pick<GroupConfigStore, "get">;
  notifications: Pick<
    NotificationService,
    "subscribersFor" | "pushToSubscribers"
  >;
  display: Pick<DisplayNameService, "group">;
  repository?: GroupSettingsRepository | undefined;
  queue?: WriteQueue | undefined;
  now?: (() => Date) | undefined;
}

/**
 * 入群申请太久没处理时，私信提醒订阅了「入群申请」的审核员。
 *
 * 每条申请只提醒一次，一个群的合成一张卡。先记下提醒到哪条再发，重启不会重复提醒。
 */
export class JoinReminderService {
  private readonly states = new Map<string, ReminderState>();
  private readonly now: () => Date;

  public constructor(private readonly options: JoinReminderOptions) {
    this.now = options.now ?? (() => new Date());
  }

  public async load(): Promise<void> {
    const rows = (await this.options.repository?.findAll()) ?? [];
    this.states.clear();
    for (const { groupId, key, value } of rows) {
      const state = key === JOIN_REMINDER_KEY ? parseState(value) : undefined;
      if (state) {
        this.states.set(groupId, state);
      }
    }
  }

  /** 返回这一轮提醒了几个群。 */
  public async runOnce(): Promise<number> {
    const { hour } = displayClock(this.now());
    if (hour < DAY_START_HOUR || hour >= DAY_END_HOUR) {
      return 0;
    }
    const groupIds = new Set(
      this.options.joinAudit.listPending().map((request) => request.groupId),
    );
    let reminded = 0;
    for (const groupId of groupIds) {
      if (await this.remind(groupId)) {
        reminded += 1;
      }
    }
    return reminded;
  }

  private async remind(groupId: string): Promise<boolean> {
    const { configStore, joinSync, notifications, display } = this.options;
    const { enabled, joinRemindHours: hours } = configStore.get(groupId);
    if (!enabled || hours <= 0) {
      return false;
    }
    const now = this.now().getTime();
    const last = this.states.get(groupId);
    if (last && now - last.sentAt < MIN_GAP_MS) {
      return false;
    }
    if (this.overdue(groupId, hours).length === 0) {
      return false;
    }
    // 没人能收时不算提醒过，等有人订阅了再发
    const recipients = notifications.subscribersFor(groupId, "join");
    if (recipients.length === 0) {
      log.debug("overdue join requests but no subscribers", { groupId });
      return false;
    }
    // 可能已经有人在 QQ 里处理了：先对一次账。刚对过或 QQ 没响应时按本地的算
    try {
      await joinSync.syncGroup(groupId);
    } catch (error) {
      log.debug("sync before reminder skipped", {
        groupId,
        error: formatError(error),
      });
    }
    const overdue = this.overdue(groupId, hours);
    if (overdue.length === 0) {
      return false;
    }
    this.record(groupId, {
      through: Math.max(...overdue.map(({ createdAt }) => createdAt.getTime())),
      sentAt: now,
    });
    const card = reminderCard({
      groupId,
      groupLabel: display.group(groupId),
      hours,
      overdue,
      pending: this.options.joinAudit.pending(groupId).length,
    });
    const summary = await notifications.pushToSubscribers({
      groupId,
      channel: "join",
      dedupeId: `join-remind:${now}`,
      recipients,
      cardFor: () => card,
    });
    log.info("join reminder sent", {
      groupId,
      overdue: overdue.length,
      ...summary,
    });
    return true;
  }

  /** 超时、还没提醒过的待审批申请，早的在前。 */
  private overdue(groupId: string, hours: number): JoinRequest[] {
    const cutoff = this.now().getTime() - hours * HOUR_MS;
    const through = this.states.get(groupId)?.through ?? 0;
    return this.options.joinAudit
      .pending(groupId)
      .filter(({ createdAt }) => {
        const at = createdAt.getTime();
        return at <= cutoff && at > through;
      })
      .sort(
        (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
      );
  }

  private record(groupId: string, state: ReminderState): void {
    this.states.set(groupId, state);
    const { repository, queue } = this.options;
    if (repository) {
      queue?.enqueue("join.reminder.save", () =>
        repository.save({
          groupId,
          key: JOIN_REMINDER_KEY,
          value: JSON.stringify(state),
        }),
      );
    }
  }
}

/** 只写数量和时间，不带申请人的信息。 */
function reminderCard({
  groupId,
  groupLabel,
  hours,
  overdue,
  pending,
}: {
  groupId: string;
  groupLabel: string;
  hours: number;
  overdue: readonly JoinRequest[];
  pending: number;
}): RichMessage {
  return renderCard({
    title: "有入群申请还没处理",
    lines: [
      `**群**：${groupLabel}`,
      `**等了超过 ${hours} 小时**：${overdue.length} 条，最早的是 ${formatDisplayTime(overdue[0]!.createdAt)} 提交的`,
      `**现在待审批**：共 ${pending} 条`,
    ],
    footer: ["每条申请只提醒一次。"],
    rows: [[viewButton("pending", "去审批", "pending", "view", groupId, 1)]],
  });
}

function parseState(value: string): ReminderState | undefined {
  try {
    const { through, sentAt } = JSON.parse(value) as Partial<ReminderState>;
    return typeof through === "number" && typeof sentAt === "number"
      ? { through, sentAt }
      : undefined;
  } catch {
    return undefined;
  }
}
