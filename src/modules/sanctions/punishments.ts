import { randomUUID } from "node:crypto";

import { formatError } from "../../bot/commandKit.js";
import type { QQOfficialAPI } from "../../infra/qq/qqOfficial.js";
import { formatDuration } from "../../kernel/duration.js";
import { AuditStatus } from "../../kernel/enums.js";
import { KeyedQueue } from "../../kernel/keyedQueue.js";
import { getLogger } from "../../kernel/logger.js";
import { utcNow } from "../../kernel/models.js";
import { newestFirst } from "../../kernel/ordering.js";
import type { BlacklistScope } from "../blacklist/blacklistRepository.js";
import type {
  PunishmentActions,
  PunishmentRecord,
  PunishmentRepository,
} from "./punishmentRepository.js";
import { WriteQueue } from "../../infra/db/writeQueue.js";
import type { AuditLog } from "../audit/audit.js";
import type { BlacklistService } from "../blacklist/blacklist.js";
import type { ModerationNotifier } from "./moderationNotifier.js";
import { seedGlobalCode } from "../identity/shortCodes.js";
import { generateRecordCode, normalizeRecordCode } from "./recordCodes.js";

const log = getLogger("punishments");

export interface PunishmentOptions {
  repository?: PunishmentRepository | undefined;
  queue?: WriteQueue | undefined;
  auditLog?: AuditLog | undefined;
  /** 处罚通知推送；未装配时只记录不推送。 */
  notifier?: ModerationNotifier | undefined;
  now?: (() => Date) | undefined;
  /** 注入随机源便于测试（默认 `crypto.randomInt`）。 */
  randomInt?: ((max: number) => number) | undefined;
}

export interface PunishmentCreateInput {
  groupId: string;
  userId: string;
  /** 执行者：默认 `bot`（关键词自动处罚）。 */
  actorId?: string | undefined;
  /** 来源：默认 `keyword`。 */
  source?: string | undefined;
  ruleReason?: string | undefined;
  messageId?: string | undefined;
  /** 触发处罚的消息原文（已压成单行并截断）；只有开启消息保留时才传。 */
  messageExcerpt?: string | undefined;
  actions: PunishmentActions;
}

export interface PunishmentActionResult {
  ok: boolean;
  text: string;
  record: PunishmentRecord;
}

/**
 * 处罚记录服务（§B7）。
 *
 * 职责：
 * - 记录一次处罚的**实际动作**（撤回 / 禁言 / 踢出 / 拉黑）与命中消息，供卡片展示与逐项撤销；
 * - 提供卡片上的调整动作：解除处罚 / 修改禁言时长 / 踢出 / 拉黑（本群或全局，走 §A5）；
 * - 每次调整都写审计。
 */
export class PunishmentService {
  private readonly records = new Map<string, PunishmentRecord>();
  private readonly turns = new KeyedQueue(Number.POSITIVE_INFINITY);
  private readonly repository: PunishmentRepository | undefined;
  private readonly queue: WriteQueue | undefined;
  private readonly auditLog: AuditLog | undefined;
  private readonly notifier: ModerationNotifier | undefined;
  private readonly now: () => Date;
  private readonly randomInt: ((max: number) => number) | undefined;

  public constructor(
    private readonly api: QQOfficialAPI,
    private readonly blacklist: BlacklistService,
    options: PunishmentOptions = {},
  ) {
    this.repository = options.repository;
    this.queue =
      options.repository !== undefined
        ? (options.queue ?? new WriteQueue())
        : undefined;
    this.auditLog = options.auditLog;
    this.notifier = options.notifier;
    this.now = options.now ?? (() => utcNow());
    this.randomInt = options.randomInt;
  }

  public get persistent(): boolean {
    return this.repository !== undefined;
  }

  public async load(): Promise<void> {
    const records = await this.repository?.findAll();
    this.records.clear();
    for (const record of records ?? []) {
      this.records.set(record.recordId, record);
      // 重启后把已有短码灌回全局码池，避免新码与历史码跨类型重码
      seedGlobalCode(record.recordId);
    }
  }

  public async flush(): Promise<void> {
    await this.queue?.flush();
  }

  /** 按短码 / `#短码` / 完整 recordId 查找（大小写不敏感）。 */
  public get(code: string | undefined): PunishmentRecord | undefined {
    const normalized = normalizeRecordCode(code);
    return normalized ? this.records.get(normalized) : undefined;
  }

  public listByGroup(groupId: string, limit = 10): PunishmentRecord[] {
    return newestFirst(
      [...this.records.values()].filter((record) => record.groupId === groupId),
      (record) => record.createdAt.getTime(),
    ).slice(0, limit);
  }

  /**
   * 全部处罚记录（新 → 旧）。
   *
   * 指令层没有「跨群处罚列表」（`/punish list` 只看本群），这条是给**管理后台的平台超管视图**用的：
   * 平台级排查「这条处罚是在哪个群做的」需要它。
   */
  public listAll(limit = Number.MAX_SAFE_INTEGER): PunishmentRecord[] {
    return newestFirst(
      this.records.values(),
      (record) => record.createdAt.getTime(),
    ).slice(0, limit);
  }

  public listForUser(
    groupId: string,
    userId: string,
    limit = 10,
  ): PunishmentRecord[] {
    return this.listByGroup(groupId, Number.MAX_SAFE_INTEGER)
      .filter((record) => record.userId === userId)
      .slice(0, limit);
  }

  /**
   * 机器人自动处理过的违规时间，用来数屡犯。
   *
   * 已解除（含申诉通过）的不算：那是误判或已经原谅的。
   */
  public offenseTimes(groupId: string, userId: string, since: Date): Date[] {
    const times: Date[] = [];
    for (const record of this.records.values()) {
      if (
        record.userId === userId &&
        record.groupId === groupId &&
        record.actorId === "bot" &&
        record.status === "active" &&
        record.createdAt >= since
      ) {
        times.push(record.createdAt);
      }
    }
    return times;
  }

  /** 建一条处罚记录（由 `MessageGuardService` 在关键词命中后调用）。 */
  public async create(input: PunishmentCreateInput): Promise<PunishmentRecord> {
    const now = this.now();
    const record: PunishmentRecord = {
      recordId: generateRecordCode(
        "处罚",
        (code) => this.records.has(code),
        this.randomInt,
      ),
      groupId: input.groupId,
      userId: input.userId,
      actorId: input.actorId ?? "bot",
      source: input.source ?? "keyword",
      ruleReason: input.ruleReason ?? "",
      messageId: input.messageId ?? "",
      messageExcerpt: input.messageExcerpt ?? "",
      actions: { ...input.actions },
      detail: "",
      status: "active",
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(record.recordId, record);
    this.persist(record);
    log.info("punishment recorded", {
      groupId: record.groupId,
      recordId: record.recordId,
      actions: record.actions,
    });
    return record;
  }

  /**
   * 执行结果回填：写入 `detail` 并推送「处罚通知」。
   *
   * 推送失败不影响处罚本身（申请/处罚已经生效），只记日志。
   */
  public async markExecuted(
    recordId: string,
    detail: string,
    { notify = true }: { notify?: boolean } = {},
  ): Promise<PunishmentRecord | undefined> {
    const record = this.records.get(recordId);
    if (!record) {
      return undefined;
    }
    const updated = this.update(record, { detail });
    if (notify) {
      await this.notify(updated);
    }
    return updated;
  }

  /** 卡片动作：解除处罚（按记录逐项撤销禁言 / 拉黑）。 */
  public async release(input: {
    code: string;
    actorId: string;
    note?: string | undefined;
  }): Promise<PunishmentActionResult | undefined> {
    return this.inTurn(input.code, async (record) => {
      if (record.status === "released") {
        return { ok: false, text: `处罚 ${label(record)} 已经解除过了。`, record };
      }
      const { undone, unmuteError } = await this.undo(record, input.actorId);
      if (unmuteError !== undefined && !muteMayBeGone(record, this.now())) {
        // 官方没解禁成功：记录保持「生效中」，可以重试；已撤销的黑名单如实记下
        const kept =
          record.actions.blacklist === ""
            ? record
            : this.update(record, { actions: { ...record.actions, blacklist: "" } });
        return {
          ok: false,
          text:
            `解除禁言失败：${unmuteError}。处罚 ${label(kept)} 仍在生效，请稍后重试，或在群里手动解除禁言。` +
            (undone.length > 0 ? `（已完成：${undone.join("、")}）` : ""),
          record: kept,
        };
      }
      const updated = this.update(record, {
        actions: { ...record.actions, muted: false, blacklist: "" },
        status: "released",
      });
      this.audit(updated, input.actorId, "release", input.note?.trim() ?? "");
      return {
        ok: true,
        text:
          `已解除处罚 ${label(updated)}` +
          (undone.length > 0 ? `：${undone.join("、")}` : "") +
          (record.actions.recalled || record.actions.kicked
            ? "（已撤回的消息与已移出的成员无法恢复）"
            : "。") +
          (unmuteError !== undefined
            ? "官方解禁没有成功；当事人如仍在群里且被禁言，需要管理员手动解除。"
            : ""),
        record: updated,
      };
    });
  }

  /** 逐项撤销能撤销的动作：返回撤销成功的那些，以及官方解禁失败的原因。 */
  private async undo(
    record: PunishmentRecord,
    actorId: string,
  ): Promise<{ undone: string[]; unmuteError: string | undefined }> {
    const { groupId, userId, actions } = record;
    const undone: string[] = [];
    let unmuteError: string | undefined;
    if (actions.muted) {
      try {
        await this.api.muteGroupMember(groupId, userId, 0);
        undone.push("解除禁言");
      } catch (error) {
        // 单个官方动作失败不阻塞其余动作，由 `release` 决定能不能算「已解除」
        unmuteError = formatError(error);
        log.warn("punishment action failed", {
          action: "unmute",
          recordId: record.recordId,
          error: unmuteError,
        });
      }
    }
    if (actions.blacklist === "group") {
      if (await this.blacklist.remove("group", groupId, userId, actorId)) {
        undone.push("解除本群黑名单");
      }
    } else if (actions.blacklist === "global") {
      if (await this.blacklist.remove("global", "", userId, actorId)) {
        undone.push("解除全局黑名单");
      }
    }
    return { undone, unmuteError };
  }

  /** 卡片动作：修改禁言时长（`seconds<=0` = 解除禁言）。 */
  public async setMute(input: {
    code: string;
    seconds: number;
    actorId: string;
  }): Promise<PunishmentActionResult | undefined> {
    return this.inTurn(input.code, async (record) => {
      try {
        await this.api.muteGroupMember(record.groupId, record.userId, input.seconds);
      } catch (error) {
        const message = formatError(error);
        log.warn("update mute duration failed", {
          recordId: record.recordId,
          error: message,
        });
        return { ok: false, text: `修改禁言时长失败：${message}`, record };
      }
      const updated = this.update(record, {
        actions: {
          ...record.actions,
          muted: input.seconds > 0,
          muteDurationSeconds: Math.max(0, input.seconds),
        },
      });
      this.audit(updated, input.actorId, "mute", `${input.seconds} 秒`);
      return {
        ok: true,
        text:
          input.seconds > 0
            ? `已把处罚 ${label(updated)} 的禁言时长改为 ${formatDuration(input.seconds)}。`
            : `已解除处罚 ${label(updated)} 的禁言。`,
        record: updated,
      };
    });
  }

  /** 卡片动作：把当事人移出群。 */
  public async kick(input: {
    code: string;
    actorId: string;
  }): Promise<PunishmentActionResult | undefined> {
    return this.inTurn(input.code, async (record) => {
      try {
        await this.api.removeGroupMember(record.groupId, record.userId);
      } catch (error) {
        const message = formatError(error);
        log.warn("punishment kick failed", {
          recordId: record.recordId,
          error: message,
        });
        return { ok: false, text: `移出群失败：${message}`, record };
      }
      const updated = this.update(record, {
        actions: { ...record.actions, kicked: true },
      });
      this.audit(updated, input.actorId, "kick", "");
      return {
        ok: true,
        text: `已把处罚 ${label(updated)} 的当事人移出群。`,
        record: updated,
      };
    });
  }

  /** 卡片动作：拉黑（本群 / 全局，走 §A5）。 */
  public async blacklistUser(input: {
    code: string;
    scope: BlacklistScope;
    actorId: string;
    reason?: string | undefined;
    expiresAt?: Date | undefined;
  }): Promise<PunishmentActionResult | undefined> {
    return this.inTurn(input.code, async (record) => {
      const added = await this.blacklist.add({
        scope: input.scope,
        groupId: record.groupId,
        userId: record.userId,
        actorId: input.actorId,
        reason: input.reason ?? `处罚 ${label(record)}`,
        source: "card",
        expiresAt: input.expiresAt,
      });
      const updated = this.update(record, {
        actions: {
          ...record.actions,
          blacklist: input.scope,
          kicked: record.actions.kicked || added.kicked.includes(record.groupId),
        },
      });
      return {
        ok: true,
        text: `处罚 ${label(updated)} 的当事人${added.detail}。`,
        record: updated,
      };
    });
  }

  /** 还有消息原文的群（原文保留期按群算，必须先知道有哪些群要处理）。 */
  public listGroupsWithExcerpts(): string[] {
    const groups = new Set<string>();
    for (const record of this.records.values()) {
      if (record.messageExcerpt.length > 0) {
        groups.add(record.groupId);
      }
    }
    return [...groups].sort();
  }

  /**
   * 清空早于 `cutoff` 的**消息原文**（§B7），返回清空条数。
   *
   * 只清原文、**保留处罚记录本身**（记录还要支撑申诉、处罚卡与审计回看）；
   * 传 `groupId` 时只清该群（原文保留期是**按群**配置的：群没设过就用平台默认值）。
   */
  public async clearMessageExcerptsBefore(
    cutoff: Date,
    groupId?: string,
  ): Promise<number> {
    let cleared = 0;
    for (const record of [...this.records.values()]) {
      if (record.messageExcerpt.length === 0) {
        continue;
      }
      if (groupId !== undefined && record.groupId !== groupId) {
        continue;
      }
      if (record.createdAt.getTime() >= cutoff.getTime()) {
        continue;
      }
      this.update(record, { messageExcerpt: "" });
      cleared += 1;
    }
    if (cleared > 0) {
      log.info("punishment message excerpts cleared", { cleared });
    }
    return cleared;
  }

  public async pruneOlderThan(cutoff: Date): Promise<number> {
    let removed = 0;
    for (const record of [...this.records.values()]) {
      if (record.createdAt < cutoff) {
        this.records.delete(record.recordId);
        removed += 1;
      }
    }
    if (removed > 0 && this.repository) {
      this.queue?.enqueue("punishment.prune", () =>
        this.repository!.deleteOlderThan(cutoff),
      );
    }
    return removed;
  }

  /** 处罚记录展示名：`#ABC123`。 */
  public labelOf(record: PunishmentRecord): string {
    return label(record);
  }

  private async notify(record: PunishmentRecord): Promise<void> {
    if (!this.notifier) {
      return;
    }
    try {
      await this.notifier.notifyPunishment(record);
    } catch (error) {
      log.warn("punishment notification failed", {
        recordId: record.recordId,
        error: formatError(error),
      });
    }
  }

  /**
   * 同一条记录的处置一个一个来，轮到时再取当前内容。
   *
   * 处置要等 QQ 回应；同时进行的话，后完成的会拿旧内容盖掉先完成的（刚解除的又变回生效中）。
   */
  private async inTurn(
    code: string,
    act: (record: PunishmentRecord) => Promise<PunishmentActionResult>,
  ): Promise<PunishmentActionResult | undefined> {
    const recordId = this.get(code)?.recordId;
    return recordId === undefined
      ? undefined
      : this.turns.run(recordId, async () => {
          const record = this.records.get(recordId);
          return record && act(record);
        });
  }

  /** 改一条记录：更新内存并写穿透。 */
  private update(
    record: PunishmentRecord,
    patch: Partial<PunishmentRecord>,
  ): PunishmentRecord {
    const updated = { ...record, ...patch, updatedAt: this.now() };
    this.records.set(updated.recordId, updated);
    this.persist(updated);
    return updated;
  }

  private persist(record: PunishmentRecord): void {
    if (this.repository) {
      this.queue?.enqueue("punishment.save", () =>
        this.repository!.save(record),
      );
    }
  }

  private audit(
    record: PunishmentRecord,
    actorId: string,
    action: "release" | "mute" | "kick",
    reason: string,
  ): void {
    this.auditLog?.append({
      recordId: randomUUID(),
      groupId: record.groupId,
      actorId,
      targetUserId: record.userId,
      action: `moderation:${action}`,
      status: AuditStatus.Executed,
      reason,
      createdAt: this.now(),
    });
  }
}

/**
 * 官方解禁失败时，禁言是否本来就可能已经不存在：当时没禁成功、当事人已被移出群、或禁言已到期。
 *
 * 这几种情况重试也不会成功，不能让记录永远解除不掉；`detail` 是执行明细，如 `recall+mute_failed`。
 */
function muteMayBeGone(record: PunishmentRecord, now: Date): boolean {
  const steps = record.detail.split("+");
  const { kicked, muteDurationSeconds } = record.actions;
  return (
    steps.includes("mute_failed") ||
    (kicked && !steps.includes("remove_failed")) ||
    record.updatedAt.getTime() + muteDurationSeconds * 1000 <= now.getTime()
  );
}

function label(record: PunishmentRecord): string {
  return `#${record.recordId}`;
}
