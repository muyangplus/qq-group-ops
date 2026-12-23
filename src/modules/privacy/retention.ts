import { getLogger } from "../../kernel/logger.js";
import { valueOf, type Provider } from "../../kernel/provider.js";
import type { AuditLogStore } from "../audit/audit.js";
import type { JoinAuditService } from "../join/joinAudit.js";
import type { MemberChangeService } from "../join/memberChanges.js";
import type { ActivityNotificationService } from "../activity/activityNotifications.js";
import type { PublicProfileService } from "../identity/publicProfiles.js";
import type { FeedbackService } from "../feedback/feedbackService.js";
import type { FormService } from "../forms/formService.js";
import type { PollService } from "../polls/pollService.js";
import type { NotificationService } from "../notifications/notifications.js";
import type { RuleHistoryService } from "../rules/ruleHistory.js";
import type { AppealService } from "../sanctions/appeals.js";
import type { PunishmentService } from "../sanctions/punishments.js";

const log = getLogger("retention");

const DAY_MS = 24 * 60 * 60 * 1_000;
export const DEFAULT_RETENTION_INTERVAL_MS = DAY_MS;

export interface RetentionOptions {
  /** 审计记录保留天数；<= 0 表示不清理。可传取值函数（热配置）。 */
  auditLogRetentionDays: Provider<number>;
  /** 已审批入群申请的保留天数；<= 0 表示不清理。可传取值函数（热配置）。 */
  joinRequestRetentionDays: Provider<number>;
  /**
   * 该群生效的**消息原文保留期**（天）：群没显式设过就用平台默认值（`/config` 里那一项）。
   *
   * 缺省不清理原文（老调用方 / 纯测试场景）。
   */
  rawMessageDaysFor?: ((groupId: string) => number) | undefined;
  /** 时钟（测试注入）。 */
  clock?: () => number;
}

export interface RetentionRunResult {
  auditRecordsRemoved: number;
  joinRequestsRemoved: number;
  notificationsRemoved: number;
  /** 本次被清理的活动通知去重行数（超过保留期的通知不再需要去重）。 */
  activityNotificationsRemoved: number;
  /** 本次被清理的处罚记录数（§B7）。 */
  punishmentsRemoved: number;
  /** 本次被清空的处罚消息原文数（§B7，只清原文、保留记录）。 */
  messageExcerptsCleared: number;
  /** 本次被清理的已处理申诉数（§B8；待处理申诉永不自动清理）。 */
  appealsRemoved: number;
  /** 本次被清理的 QQ 昵称与头像数（超过保留期没再出现的人）。 */
  publicProfilesRemoved: number;
  /** 本次被清理的投票数（连同选票）；进行中的不清。 */
  pollsRemoved: number;
  /** 本次被清理的群成员进出记录数。 */
  memberChangesRemoved: number;
  /** 本次被清理的收集表数（连同填写内容）；还在收的不清。 */
  formsRemoved: number;
  /** 本次被清理的举报和意见数；待处理的不清。 */
  feedbackRemoved: number;
  /** 本次被清理的规则改动记录数。 */
  ruleChangesRemoved: number;
}

/**
 * 数据保留清理（只做**数据库清理**，不含 TTL 过期）。
 *
 * 由统一扫描周期驱动（`TickScheduler`，注册时声明 24h 的 `minIntervalMs`），启动时先跑一次；
 * 只清理「已过期」的数据：
 * - 审计记录早于 `AUDIT_LOG_RETENTION_DAYS`；
 * - 已审批的入群申请早于 `AUDIT_LOG_RETENTION_DAYS`（待审批的永不清理）；
 * - 入群申请推送的投递记录早于 `AUDIT_LOG_RETENTION_DAYS`（只用于去重与排查）；
 * - 活动通知的去重行早于同一保留期（超过保留期后已无去重意义，避免无限增长）。
 *
 * 注意：处罚**消息原文**默认不落库；只有本群 `rawMessageRetentionDays > 0` 时才写入，
 * 并按 `RAW_MESSAGE_RETENTION_DAYS` 单独清空（只清原文，处罚记录本身照旧保留）。
 *
 * 「待审批申请 TTL 过期」不在这里：它改成每轮扫描检查（`join-pending-ttl` 任务），
 * 免得 `/pending` 里的僵尸申请最坏要等 24 小时才消失。
 */
export class RetentionService {
  private readonly clock: () => number;

  public constructor(
    private readonly auditLog: AuditLogStore,
    private readonly joinAudit: JoinAuditService,
    private readonly options: Provider<RetentionOptions>,
    private readonly notifications?: NotificationService,
    private readonly activityNotifications?: ActivityNotificationService,
    private readonly punishments?: PunishmentService,
    private readonly appeals?: AppealService,
    private readonly publicProfiles?: PublicProfileService,
    private readonly polls?: PollService,
    private readonly memberChanges?: MemberChangeService,
    private readonly forms?: FormService,
    private readonly feedback?: FeedbackService,
    private readonly ruleHistory?: RuleHistoryService,
  ) {
    // 时钟只在测试里注入，构造时定下来就行（不随热配置变化）
    this.clock =
      typeof options === "function"
        ? Date.now
        : (options.clock ?? Date.now);
  }

  public async runOnce(): Promise<RetentionRunResult> {
    const now = this.clock();
    // 热配置：保留期在**用的时候**取当前值（`/config` 改完立即生效）
    const options = valueOf(this.options);
    const result: RetentionRunResult = {
      auditRecordsRemoved: 0,
      joinRequestsRemoved: 0,
      notificationsRemoved: 0,
      activityNotificationsRemoved: 0,
      punishmentsRemoved: 0,
      messageExcerptsCleared: 0,
      appealsRemoved: 0,
      publicProfilesRemoved: 0,
      pollsRemoved: 0,
      memberChangesRemoved: 0,
      formsRemoved: 0,
      feedbackRemoved: 0,
      ruleChangesRemoved: 0,
    };

    const auditDays = valueOf(options.auditLogRetentionDays);
    const joinDays = valueOf(options.joinRequestRetentionDays);

    if (auditDays > 0) {
      const cutoff = new Date(now - auditDays * DAY_MS);
      result.auditRecordsRemoved = await this.auditLog.pruneOlderThan(cutoff);
      // 处罚 / 申诉记录与审计同一保留期：处罚记录本身只保留动作与规则说明。
      result.punishmentsRemoved =
        (await this.punishments?.pruneOlderThan(cutoff)) ?? 0;
      result.appealsRemoved = (await this.appeals?.pruneOlderThan(cutoff)) ?? 0;
      result.publicProfilesRemoved =
        (await this.publicProfiles?.pruneOlderThan(cutoff)) ?? 0;
      result.pollsRemoved = (await this.polls?.pruneOlderThan(cutoff)) ?? 0;
      result.memberChangesRemoved =
        (await this.memberChanges?.pruneOlderThan(cutoff)) ?? 0;
      result.formsRemoved = (await this.forms?.pruneOlderThan(cutoff)) ?? 0;
      result.feedbackRemoved =
        (await this.feedback?.pruneOlderThan(cutoff)) ?? 0;
      result.ruleChangesRemoved =
        (await this.ruleHistory?.pruneOlderThan(cutoff)) ?? 0;
    }
    // §B7：消息原文的保留期是**按群**算的（群没显式设过就用平台默认值，`/config` 里那一项），
    // 所以要先问「哪些群还有原文」，再按各群生效值分别清 —— 清空原文后处罚记录仍保留。
    const excerptGroups = this.punishments?.listGroupsWithExcerpts() ?? [];
    for (const groupId of excerptGroups) {
      const days = options.rawMessageDaysFor?.(groupId) ?? 0;
      if (days <= 0) {
        // `-1` = 永久保留 / `0` = 根本没存（或已关闭），都不清
        continue;
      }
      result.messageExcerptsCleared +=
        (await this.punishments?.clearMessageExcerptsBefore(
          new Date(now - days * DAY_MS),
          groupId,
        )) ?? 0;
    }
    if (joinDays > 0) {
      const cutoff = new Date(now - joinDays * DAY_MS);
      result.joinRequestsRemoved =
        await this.joinAudit.pruneReviewedOlderThan(cutoff);
      result.notificationsRemoved =
        (await this.notifications?.pruneDeliveredOlderThan(cutoff)) ?? 0;
      result.activityNotificationsRemoved =
        (await this.activityNotifications?.pruneOlderThan(cutoff)) ?? 0;
    }

    if (
      result.auditRecordsRemoved > 0 ||
      result.joinRequestsRemoved > 0 ||
      result.notificationsRemoved > 0 ||
      result.activityNotificationsRemoved > 0 ||
      result.punishmentsRemoved > 0 ||
      result.messageExcerptsCleared > 0 ||
      result.appealsRemoved > 0 ||
      result.publicProfilesRemoved > 0 ||
      result.pollsRemoved > 0 ||
      result.memberChangesRemoved > 0 ||
      result.formsRemoved > 0 ||
      result.feedbackRemoved > 0 ||
      result.ruleChangesRemoved > 0
    ) {
      log.info("retention cleanup finished", { ...result });
    } else {
      log.debug("retention cleanup finished", { ...result });
    }
    return result;
  }
}
