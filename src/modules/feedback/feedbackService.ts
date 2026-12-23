import { randomUUID } from "node:crypto";

import type { WriteQueue } from "../../infra/db/writeQueue.js";
import { AuditStatus, PermissionLevel } from "../../kernel/enums.js";
import type { AuditLog } from "../audit/audit.js";
import type { IdentityMapService } from "../identity/identityMap.js";
import {
  reserveGlobalCode,
  seedGlobalCode,
  SHORT_CODE_LENGTH,
} from "../identity/shortCodes.js";
import type { JoinAuditService } from "../join/joinAudit.js";
import type { MemberChangeService } from "../join/memberChanges.js";
import type { NotificationService } from "../notifications/notifications.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { GroupSettingsRepository } from "../rules/groupSettingsRepository.js";
import {
  checkContent,
  FEEDBACK_DAILY_LIMIT,
  FEEDBACK_KIND_LABELS,
  FEEDBACK_NOTE_MAX,
  FEEDBACK_STATUS_LABELS,
  type FeedbackDecision,
  type FeedbackKind,
  type FeedbackTicket,
} from "./feedback.js";
import { feedbackHandledCard, feedbackNoticeCard } from "./feedbackCards.js";
import type { FeedbackRepository } from "./feedbackRepository.js";

/** 每群开关在 `group_settings` 里的键。 */
export const FEEDBACK_ENABLED_KEY = "feedbackEnabled";

const DAY_MS = 24 * 60 * 60_000;

export interface FeedbackServiceOptions {
  repository?: FeedbackRepository | undefined;
  settings?: GroupSettingsRepository | undefined;
  queue?: WriteQueue | undefined;
  permissions: PermissionService;
  identityMap?: Pick<IdentityMapService, "getQq" | "resolveUserId"> | undefined;
  /** 推断提交人在哪个群。 */
  memberChanges?: MemberChangeService | undefined;
  joinAudit?: JoinAuditService | undefined;
  notifications?:
    | Pick<
        NotificationService,
        "subscribersFor" | "pushToSubscribers" | "sendPrivateCard"
      >
    | undefined;
  groupLabel?: ((groupId: string) => string) | undefined;
  audit?: AuditLog | undefined;
  now?: () => Date;
}

/**
 * 举报和意见箱：成员私信提交，本群审核员处理。
 *
 * 不自动处罚任何人；被举报的人自己看不到、也处理不了针对他的那一条。
 */
export class FeedbackService {
  private readonly tickets = new Map<string, FeedbackTicket>();
  private readonly enabledGroups = new Set<string>();
  /** 用户 → 最近 24 小时的提交时间；撤回也算，免得反复提交刷屏。 */
  private readonly recent = new Map<string, number[]>();
  private readonly now: () => Date;

  public constructor(private readonly options: FeedbackServiceOptions) {
    this.now = options.now ?? (() => new Date());
  }

  public async load(): Promise<void> {
    const { repository, settings } = this.options;
    if (settings) {
      const rows = await settings.findAll();
      this.enabledGroups.clear();
      for (const { groupId, key, value } of rows) {
        if (key === FEEDBACK_ENABLED_KEY && value === "true") {
          this.enabledGroups.add(groupId);
        }
      }
    }
    if (repository) {
      const tickets = await repository.findAll();
      this.tickets.clear();
      this.recent.clear();
      for (const ticket of tickets) {
        seedGlobalCode(ticket.code);
        this.tickets.set(ticket.code, ticket);
        this.remember(ticket.userId, ticket.createdAt);
      }
    }
  }

  /* ------------------------------ 开关 ------------------------------ */

  public isEnabled(groupId: string): boolean {
    return this.enabledGroups.has(groupId);
  }

  public setEnabled(groupId: string, enabled: boolean, actorId: string): void {
    if (this.isEnabled(groupId) === enabled) {
      return;
    }
    if (enabled) {
      this.enabledGroups.add(groupId);
    } else {
      this.enabledGroups.delete(groupId);
    }
    const { settings, queue } = this.options;
    if (settings) {
      queue?.enqueue("feedback.enabled", () =>
        enabled
          ? settings.save({ groupId, key: FEEDBACK_ENABLED_KEY, value: "true" })
          : settings.remove(groupId, FEEDBACK_ENABLED_KEY),
      );
    }
    this.audit(
      groupId,
      actorId,
      "feedback_box",
      enabled ? "打开举报和意见箱" : "关闭举报和意见箱",
    );
  }

  public listEnabledGroups(): string[] {
    return [...this.enabledGroups];
  }

  /**
   * 没写群号时交给哪个群：只有一个群开了就用它，否则按进群记录找他在的群。
   * 认不出来返回 `undefined`，由本人写群号。
   */
  public guessGroup(userId: string): string | undefined {
    const groups = [...this.enabledGroups];
    if (groups.length === 1) {
      return groups[0];
    }
    const joined = groups.filter((groupId) => this.seemsMember(groupId, userId));
    return joined.length === 1 ? joined[0] : undefined;
  }

  /* ------------------------------ 提交人 ------------------------------ */

  /** @throws 没开、内容不合规，或今天交得太多。 */
  public submit(input: {
    groupId: string;
    userId: string;
    kind: FeedbackKind;
    targetQq?: string | undefined;
    content: string;
  }): FeedbackTicket {
    const { groupId, userId, kind, targetQq = "" } = input;
    if (!this.isEnabled(groupId)) {
      throw new Error("这个群没有开举报和意见箱。");
    }
    const content = checkContent(kind, input.content);
    const createdAt = this.now();
    if (this.recentOf(userId, createdAt).length >= FEEDBACK_DAILY_LIMIT) {
      throw new Error(
        `24 小时内最多提交 ${FEEDBACK_DAILY_LIMIT} 条，请晚点再来。`,
      );
    }
    const ticket: FeedbackTicket = {
      code: reserveGlobalCode(SHORT_CODE_LENGTH),
      groupId,
      userId,
      kind,
      targetQq,
      targetUserId:
        targetQq === ""
          ? undefined
          : this.options.identityMap?.resolveUserId(targetQq),
      content,
      status: "pending",
      note: "",
      createdAt,
    };
    this.remember(userId, createdAt);
    this.save(ticket);
    return ticket;
  }

  /** 本人提交过的，新的在前。 */
  public submittedBy(userId: string): FeedbackTicket[] {
    return this.all().filter((ticket) => ticket.userId === userId);
  }

  /** 撤回自己还没处理的；不是自己的、已处理的返回 `false`。 */
  public withdraw(code: string | undefined, userId: string): boolean {
    const ticket = this.find(code);
    if (ticket?.userId !== userId || ticket.status !== "pending") {
      return false;
    }
    this.drop(ticket.code);
    return true;
  }

  /* ------------------------------ 审核员 ------------------------------ */

  /** 全部，新的在前；不按人过滤，只给不代表某个人的调用方用。 */
  public list(groupId?: string): FeedbackTicket[] {
    return this.all().filter(
      (ticket) => groupId === undefined || ticket.groupId === groupId,
    );
  }

  /** 这个人能看到的，新的在前；不传群 = 他看得到的全部群。 */
  public listFor(viewerId: string, groupId?: string): FeedbackTicket[] {
    return this.list(groupId).filter((ticket) => this.canView(ticket, viewerId));
  }

  /** 按短码找他能看到的；看不到的和不存在的一样返回 `undefined`。 */
  public findFor(
    viewerId: string,
    code: string | undefined,
  ): FeedbackTicket | undefined {
    const ticket = this.find(code);
    return ticket && this.canView(ticket, viewerId) ? ticket : undefined;
  }

  /** 是不是被举报的那个人；QQ 号没绑定过的认不出来。 */
  public isTarget(
    { targetQq, targetUserId }: FeedbackTicket,
    userId: string,
  ): boolean {
    return (
      targetUserId === userId ||
      (targetQq !== "" && this.options.identityMap?.getQq(userId) === targetQq)
    );
  }

  /** 提交人是谁只给群管理员以上看，审核员看不到。 */
  public canSeeSubmitter(ticket: FeedbackTicket, viewerId: string): boolean {
    return this.options.permissions.meetsInGroup(
      viewerId,
      ticket.groupId,
      PermissionLevel.GroupAdmin,
    );
  }

  /**
   * 标记处理结果，并私信提交人。
   *
   * @throws 已经处理过，或备注太长。
   */
  public decide(
    ticket: FeedbackTicket,
    actorId: string,
    decision: FeedbackDecision,
    note = "",
  ): FeedbackTicket {
    const current = this.tickets.get(ticket.code);
    if (current?.status !== "pending") {
      throw new Error("这一条已经处理过了，或者提交人撤回了。");
    }
    const trimmed = note.trim();
    if (trimmed.length > FEEDBACK_NOTE_MAX) {
      throw new Error(`备注最多 ${FEEDBACK_NOTE_MAX} 个字。`);
    }
    const decided: FeedbackTicket = {
      ...current,
      status: decision,
      handlerId: actorId,
      note: trimmed,
      handledAt: this.now(),
    };
    this.save(decided);
    this.audit(
      ticket.groupId,
      actorId,
      "feedback_decide",
      `${FEEDBACK_KIND_LABELS[ticket.kind]} #${ticket.code}：${FEEDBACK_STATUS_LABELS[decision]}`,
    );
    return decided;
  }

  /** 告诉审核员有新的一条；卡片上不带内容和提交人。 */
  public async notifyReviewers(ticket: FeedbackTicket): Promise<void> {
    const { notifications } = this.options;
    if (!notifications) {
      return;
    }
    await notifications.pushToSubscribers({
      groupId: ticket.groupId,
      channel: "punish",
      dedupeId: `feedback:${ticket.code}`,
      // 话题门槛可以调低，这里再按审核员卡一次
      recipients: notifications
        .subscribersFor(ticket.groupId, "punish")
        .filter((userId) => this.canView(ticket, userId)),
      cardFor: () => feedbackNoticeCard(ticket, this.groupLabel(ticket.groupId)),
    });
  }

  /** 告诉提交人处理完了；不写结果和处理人。 */
  public async notifySubmitter(ticket: FeedbackTicket): Promise<void> {
    await this.options.notifications?.sendPrivateCard(
      ticket.userId,
      feedbackHandledCard(ticket, this.groupLabel(ticket.groupId)),
    );
  }

  /** 删掉早就处理完的；待处理的不删。返回删除条数。 */
  public async pruneOlderThan(cutoff: Date): Promise<number> {
    const expired = [...this.tickets.values()].filter(
      ({ handledAt }) => handledAt !== undefined && handledAt < cutoff,
    );
    for (const { code } of expired) {
      this.drop(code);
    }
    if (expired.length > 0) {
      await this.options.queue?.flush();
    }
    return expired.length;
  }

  /* ------------------------------ 内部 ------------------------------ */

  private canView(ticket: FeedbackTicket, viewerId: string): boolean {
    return (
      this.options.permissions.meetsInGroup(
        viewerId,
        ticket.groupId,
        PermissionLevel.Moderator,
      ) && !this.isTarget(ticket, viewerId)
    );
  }

  private find(code: string | undefined): FeedbackTicket | undefined {
    return this.tickets.get(
      (code ?? "").trim().replace(/^#/u, "").toUpperCase(),
    );
  }

  private all(): FeedbackTicket[] {
    return [...this.tickets.values()].sort(
      (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
    );
  }

  private seemsMember(groupId: string, userId: string): boolean {
    const { memberChanges, joinAudit } = this.options;
    const joinedAt = Math.max(
      memberChanges?.lastJoinedAt(groupId, userId)?.getTime() ?? 0,
      joinAudit?.lastApprovedAt(groupId, userId)?.getTime() ?? 0,
    );
    const leftAt =
      memberChanges?.lastDeparture(groupId, userId)?.at.getTime() ?? 0;
    return joinedAt > leftAt;
  }

  private groupLabel(groupId: string): string {
    return this.options.groupLabel?.(groupId) ?? groupId;
  }

  private recentOf(userId: string, now: Date): number[] {
    return (this.recent.get(userId) ?? []).filter(
      (at) => now.getTime() - at < DAY_MS,
    );
  }

  private remember(userId: string, at: Date): void {
    this.recent.set(userId, [...this.recentOf(userId, at), at.getTime()]);
  }

  private save(ticket: FeedbackTicket): void {
    this.tickets.set(ticket.code, ticket);
    const { repository, queue } = this.options;
    if (repository) {
      queue?.enqueue("feedback.save", () => repository.save(ticket));
    }
  }

  private drop(code: string): void {
    this.tickets.delete(code);
    const { repository, queue } = this.options;
    if (repository) {
      queue?.enqueue("feedback.remove", () => repository.remove(code));
    }
  }

  private audit(
    groupId: string,
    actorId: string,
    action: string,
    reason: string,
  ): void {
    this.options.audit?.append({
      recordId: randomUUID(),
      groupId,
      actorId,
      action,
      status: AuditStatus.Executed,
      reason,
      createdAt: this.now(),
    });
  }
}
