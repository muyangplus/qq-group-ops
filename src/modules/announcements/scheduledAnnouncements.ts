import { randomUUID } from "node:crypto";

import { AuditStatus } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { AuditLog } from "../audit/audit.js";
import type { EveryoneMentionService } from "../notifications/everyoneMention.js";
import {
  describeContent,
  describeUpdate,
  mergeAnnouncementContent,
  normalizeAnnouncementContent,
} from "./announcementContent.js";
import {
  AnnouncementDelivery,
  ownerOf,
  type AnnouncementSender,
} from "./announcementDelivery.js";
import {
  checkAnnouncementImage,
  type AnnouncementImageStore,
} from "./announcementImages.js";
import {
  DEFAULT_ANNOUNCEMENT_HOURLY_LIMIT,
  MAX_ANNOUNCEMENTS_PER_GROUP,
  type AnnouncementContentInput,
  type ScheduledAnnouncement,
} from "./announcementModel.js";
import { renderAnnouncementPreview } from "./announcementRender.js";
import type { ScheduledAnnouncementStore } from "./announcementStore.js";
import {
  ANNOUNCEMENT_NEXT_TIMES,
  cronMatches,
  minuteKeyOf,
  nextTimesOfCron,
  parseCronExpression,
} from "./cron.js";

/** 模块对外的统一入口：外部只从这个文件引用，内部怎么拆文件与它们无关。 */
export * from "./announcementModel.js";
export * from "./cron.js";
export {
  normalizeAnnouncementContent,
  type ContentNormalizeResult,
} from "./announcementContent.js";
export {
  ANNOUNCEMENT_IMAGE_MAX_BYTES,
  AnnouncementImageStore,
  imageMimeOf,
} from "./announcementImages.js";
export { parseStoredAnnouncements } from "./announcementCodec.js";
export type { AnnouncementSender } from "./announcementDelivery.js";
export {
  packButtonRows,
  renderAnnouncementMessage,
  renderAnnouncementPreview,
} from "./announcementRender.js";
export { ScheduledAnnouncementStore } from "./announcementStore.js";

const log = getLogger("scheduled-announcements");

const HOUR_MS = 60 * 60 * 1_000;
const NOT_FOUND = "定时发言不存在（可能刚被删掉）";

export interface AnnouncementRunSummary {
  fired: number;
  sent: number;
  failed: number;
  /** 按钮被平台拒 / 被降级掉的消息条数。 */
  degraded: number;
  skippedDisabled: number;
  skippedNotDue: number;
  skippedDuplicate: number;
  skippedRateLimited: number;
  skippedInvalid: number;
}

type Failure = { ok: false; error: string };

export type AnnouncementMutationResult =
  | { ok: true; announcement: ScheduledAnnouncement }
  | Failure;

/** 启停结果：本来就是这个状态时如实回 `changed: false`（不写审计）。 */
export type AnnouncementToggleResult =
  | { ok: true; announcement: ScheduledAnnouncement; changed: boolean }
  | Failure;

/** 可以分开改的三样：时间表 / 启停 / 内容（内容也只传要改的字段）。 */
export interface AnnouncementPatch {
  cron?: string | undefined;
  enabled?: boolean | undefined;
  content?: AnnouncementContentInput | undefined;
}

export interface ScheduledAnnouncementServiceOptions {
  store: ScheduledAnnouncementStore;
  sender?: AnnouncementSender | undefined;
  /** 图片目录；没有时不能给任务加图片。 */
  images?: AnnouncementImageStore | undefined;
  /** 没有时任务里的 @全体 不生效，正文照发。 */
  everyoneMention?: EveryoneMentionService | undefined;
  audit?: AuditLog | undefined;
  now?: (() => Date) | undefined;
  /** 每群每小时触发上限（热配置；`0` = 不限制）。 */
  hourlyLimit?: (() => number) | undefined;
  /** 群展示名（失败私信里给「哪个群」，不把内部长 id 甩给人看）。 */
  groupLabel?: ((groupId: string) => string) | undefined;
}

/**
 * 机器人定时发言（默认关闭；**每群群管 130 各自配本群**）。
 *
 * 这一层不做权限判断：指令层与后台写端点各自按「本群 130」判完再调这里，
 * 保证两条入口走的是同一份校验、同一份落库、同一份发送（ADR-0058）。
 *
 * 幂等口径（ADR-0062）：去重键是「任务 + 触发的那一分钟」，
 * 因此**重启不重发**、**错过的时间点不补发**（进程停了几小时也只是错过，不倒回来发）。
 */
export class ScheduledAnnouncementService {
  private readonly store: ScheduledAnnouncementStore;
  private readonly delivery: AnnouncementDelivery;
  private readonly images: AnnouncementImageStore | undefined;
  private readonly audit: AuditLog | undefined;
  private readonly now: () => Date;
  private readonly hourlyLimitOf: () => number;

  public constructor(options: ScheduledAnnouncementServiceOptions) {
    this.store = options.store;
    this.audit = options.audit;
    this.images = options.images;
    this.now = options.now ?? (() => new Date());
    this.hourlyLimitOf =
      options.hourlyLimit ?? (() => DEFAULT_ANNOUNCEMENT_HOURLY_LIMIT);
    this.delivery = new AnnouncementDelivery({
      sender: options.sender,
      images: options.images,
      everyoneMention: options.everyoneMention,
      now: this.now,
      groupLabel: options.groupLabel ?? ((groupId) => groupId),
    });
  }

  /* ------------------------------ 查询 ------------------------------ */

  public list(groupId: string): ScheduledAnnouncement[] {
    return this.store.list(groupId);
  }

  public all(): ScheduledAnnouncement[] {
    return this.store.all();
  }

  public find(id: string): ScheduledAnnouncement | undefined {
    return this.store.find(id);
  }

  /** 后 N 次执行时间（配置 / 查询都靠它，前端与卡片共用）。 */
  public nextTimes(
    cron: string,
    count = ANNOUNCEMENT_NEXT_TIMES,
    from = this.now(),
  ): Date[] {
    return nextTimesOfCron(cron, from, count);
  }

  public preview(
    announcement: ScheduledAnnouncement,
    options: {
      groupLabel: string;
      globalEnabled: boolean;
      count?: number;
      title?: string | undefined;
    },
  ): RichMessage {
    return renderAnnouncementPreview({
      announcement,
      groupLabel: options.groupLabel,
      globalEnabled: options.globalEnabled,
      nextTimes: this.nextTimes(announcement.cron, options.count),
      title: options.title,
    });
  }

  /* ------------------------------ 配置 ------------------------------ */

  /** 新建任务：**默认停用**，必须显式开启（用户口径：默认关闭）。 */
  public create(input: {
    groupId: string;
    cron: string;
    content: AnnouncementContentInput;
    actorId: string;
  }): AnnouncementMutationResult {
    const groupId = input.groupId.trim();
    if (groupId.length === 0) {
      return { ok: false, error: "没有指定群" };
    }
    const parsed = parseCronExpression(input.cron);
    if (!parsed.ok) {
      return parsed;
    }
    const normalized = normalizeAnnouncementContent(input.content);
    if (!normalized.ok) {
      return normalized;
    }
    if (this.store.list(groupId).length >= MAX_ANNOUNCEMENTS_PER_GROUP) {
      return {
        ok: false,
        error: `每个群最多 ${MAX_ANNOUNCEMENTS_PER_GROUP} 条定时发言（先删掉不用的）`,
      };
    }
    const at = this.now().toISOString();
    const announcement: ScheduledAnnouncement = {
      id: randomUUID(),
      groupId,
      cron: input.cron.trim(),
      enabled: false,
      content: normalized.content,
      createdBy: input.actorId,
      createdAt: at,
      updatedAt: at,
    };
    this.store.put(announcement);
    this.appendAudit(
      input.actorId,
      groupId,
      "announce_create",
      AuditStatus.Executed,
      `新建定时发言：${announcement.cron}（默认停用）`,
    );
    return { ok: true, announcement };
  }

  /** 改一条任务：cron / 内容 / 启停都能分开改，改动写审计。 */
  public update(
    id: string,
    patch: AnnouncementPatch,
    actorId: string,
  ): AnnouncementMutationResult {
    const current = this.store.find(id);
    if (!current) {
      return { ok: false, error: NOT_FOUND };
    }
    if (patch.cron !== undefined) {
      const parsed = parseCronExpression(patch.cron);
      if (!parsed.ok) {
        return parsed;
      }
    }
    let content = current.content;
    if (patch.content !== undefined) {
      const merged = mergeAnnouncementContent(content, patch.content);
      if (!merged.ok) {
        return merged;
      }
      content = merged.content;
    }
    const updated: ScheduledAnnouncement = {
      ...current,
      cron: patch.cron?.trim() ?? current.cron,
      enabled: patch.enabled ?? current.enabled,
      content,
      updatedBy: actorId,
      updatedAt: this.now().toISOString(),
    };
    this.store.put(updated);
    this.appendAudit(
      actorId,
      current.groupId,
      "announce_update",
      AuditStatus.Executed,
      describeUpdate(current, updated),
    );
    this.dropImage(current, updated);
    return { ok: true, announcement: updated };
  }

  public remove(id: string, actorId: string): AnnouncementMutationResult {
    const removed = this.store.remove(id);
    if (!removed) {
      return { ok: false, error: NOT_FOUND };
    }
    this.appendAudit(
      actorId,
      removed.groupId,
      "announce_remove",
      AuditStatus.Executed,
      `删除定时发言：${removed.cron}（${describeContent(removed.content)}）`,
    );
    this.dropImage(removed);
    return { ok: true, announcement: removed };
  }

  /** 给任务加图片或换一张；格式和大小在这里校验。 */
  public async setImage(
    id: string,
    data: Uint8Array,
    actorId: string,
  ): Promise<AnnouncementMutationResult> {
    if (!this.images) {
      return { ok: false, error: "图片目录未装配" };
    }
    if (!this.store.find(id)) {
      return { ok: false, error: NOT_FOUND };
    }
    const checked = checkAnnouncementImage(data);
    if (!checked.ok) {
      return checked;
    }
    const image = await this.images.save(data, checked.type);
    // 存文件期间任务可能被删掉，那样刚存的文件也不留
    const updated = this.update(id, { content: { image } }, actorId);
    if (!updated.ok) {
      await this.images.remove(image);
    }
    return updated;
  }

  /** 任务的原图（后台预览用）。 */
  public async readImage(
    id: string,
  ): Promise<{ file: string; data: Uint8Array } | undefined> {
    const image = this.store.find(id)?.content.image;
    const data = image && (await this.images?.read(image));
    return image && data ? { file: image.file, data } : undefined;
  }

  /** 任务被删或换了图片：旧文件不再有人用。 */
  private dropImage(
    before: ScheduledAnnouncement,
    after?: ScheduledAnnouncement,
  ): void {
    const { image } = before.content;
    if (image && image.file !== after?.content.image?.file) {
      void this.images?.remove(image);
    }
  }

  public setEnabled(
    id: string,
    enabled: boolean,
    actorId: string,
  ): AnnouncementToggleResult {
    const current = this.store.find(id);
    if (!current) {
      return { ok: false, error: NOT_FOUND };
    }
    if (current.enabled === enabled) {
      return { ok: true, announcement: current, changed: false };
    }
    const updated = this.update(id, { enabled }, actorId);
    return updated.ok ? { ...updated, changed: true } : updated;
  }

  /* ------------------------------ 触发 ------------------------------ */

  /** 「立即发送」：手工触发一次（同样计入每小时上限，防止拿来刷频）。 */
  public async sendNow(
    id: string,
    actorId: string,
  ): Promise<{ ok: boolean; detail: string }> {
    const task = this.store.find(id);
    if (!task) {
      return { ok: false, detail: NOT_FOUND };
    }
    const now = this.now();
    const limited = this.rateLimitOf(task.groupId, now);
    if (limited !== undefined) {
      return { ok: false, detail: limited };
    }
    const { ok } = await this.fire(task, "手动发送", now, actorId);
    return { ok, detail: ok ? "已发送" : "没有发出去（原因见私信与日志）" };
  }

  /**
   * 扫一轮：到点、启用、且这一分钟还没发过的任务 → 发出去。
   *
   * 精度 = `SCAN_INTERVAL_MS`（定时发言只能精确到分钟）；进程停过就跳过那些时间点，
   * **不补发**（用户口径）。
   */
  public async runOnce(now = this.now()): Promise<AnnouncementRunSummary> {
    const summary = emptySummary();
    for (const task of this.store.all()) {
      const skipped = this.skipReason(task, now);
      if (skipped !== undefined) {
        summary[skipped] += 1;
        continue;
      }
      const limited = this.rateLimitOf(task.groupId, now);
      if (limited !== undefined) {
        summary.skippedRateLimited += 1;
        await this.skipRateLimited(task, now, limited);
        continue;
      }
      summary.fired += 1;
      const outcome = await this.fire(task, "到点发送", now);
      summary[outcome.ok ? "sent" : "failed"] += 1;
      if (outcome.degraded) {
        summary.degraded += 1;
      }
    }
    return summary;
  }

  /** 这一轮不该发的原因（对应汇总里的计数字段）；该发返回 undefined。 */
  private skipReason(
    task: ScheduledAnnouncement,
    now: Date,
  ):
    | "skippedDisabled"
    | "skippedInvalid"
    | "skippedNotDue"
    | "skippedDuplicate"
    | undefined {
    if (!task.enabled) {
      return "skippedDisabled";
    }
    const parsed = parseCronExpression(task.cron);
    if (!parsed.ok) {
      log.warn("scheduled announcement has invalid cron", {
        taskId: task.id,
        groupId: task.groupId,
        error: parsed.error,
      });
      return "skippedInvalid";
    }
    if (!cronMatches(parsed.spec, now)) {
      return "skippedNotDue";
    }
    return task.lastFiredAt === minuteKeyOf(now)
      ? "skippedDuplicate"
      : undefined;
  }

  /** 超过每小时上限的提示文案；没超返回 undefined。 */
  private rateLimitOf(groupId: string, at: Date): string | undefined {
    const limit = this.hourlyLimitOf();
    if (limit <= 0) {
      return undefined;
    }
    const since = new Date(at.getTime() - HOUR_MS);
    const used = this.store.firesSince(groupId, since).length;
    return used < limit
      ? undefined
      : `本群这一小时已经发了 ${used} 条定时发言（上限 ${limit} 条），这次不发。`;
  }

  private async skipRateLimited(
    task: ScheduledAnnouncement,
    now: Date,
    reason: string,
  ): Promise<void> {
    log.warn("scheduled announcement skipped: hourly limit", {
      taskId: task.id,
      groupId: task.groupId,
      limit: this.hourlyLimitOf(),
    });
    // 同一分钟不再反复尝试；这一分钟算「已处理」，但**不写触发记录**（它没发）
    this.store.markFired(task.id, minuteKeyOf(now));
    await this.delivery.notifyFailure(task, reason);
  }

  private async fire(
    task: ScheduledAnnouncement,
    trigger: "到点发送" | "手动发送",
    at: Date,
    actorId = ownerOf(task),
  ): Promise<{ ok: boolean; degraded: boolean }> {
    // 手动试发不 @：免得试一下就用掉当天唯一的一次
    const outcome = await this.delivery.send(task, {
      mentionAll: trigger === "到点发送",
    });
    // 先记「这一分钟处理过了」：失败也不重试（下一轮不是同一个触发时刻）。
    // 手动发送不记，否则同一分钟到点的那条会被当成已经发过
    if (trigger === "到点发送") {
      this.store.markFired(task.id, minuteKeyOf(at));
    }
    this.store.recordFire(task.groupId, task.id, at);
    const fields = {
      taskId: task.id,
      groupId: task.groupId,
      detail: outcome.detail,
    };
    const { imageError, mention } = outcome;
    const mentionNote =
      mention && mention.status !== "sent"
        ? [`没有确认 @ 到全体：${mention.reason}`]
        : mention
          ? ["已 @全体"]
          : [];
    if (!outcome.ok) {
      this.auditFire(task, actorId, AuditStatus.Rejected, `${trigger}失败：${outcome.detail}`);
      log.warn("scheduled announcement failed", fields);
      // 只私信配置者（群里不留失败痕迹，免得像机器人抽风）
      await this.delivery.notifyFailure(
        task,
        `定时发言发送失败：${outcome.detail}`,
      );
      return { ok: false, degraded: false };
    }
    const notes = [
      outcome.detail,
      ...(imageError === undefined ? [] : [`图片没发出去：${imageError}`]),
      ...mentionNote,
    ].filter((note) => note.length > 0);
    const detail = notes.length > 0 ? `（${notes.join("；")}）` : "";
    this.auditFire(
      task,
      actorId,
      AuditStatus.Executed,
      `${trigger}：${outcome.mode}${detail}`,
    );
    log.info("scheduled announcement sent", { ...fields, mode: outcome.mode });
    if (imageError !== undefined) {
      log.warn("scheduled announcement image failed", { ...fields, imageError });
      await this.delivery.notifyFailure(
        task,
        `${imageError}。正文已经发出，图片不会自动重发。`,
        "定时发言的图片没有发出去",
      );
    }
    // 总开关关着、当天用过属于正常情况，只记审计
    if (mention?.status === "failed") {
      await this.delivery.notifyFailure(
        task,
        `${mention.reason}。正文已经发出。请确认机器人是群管理员，并且群主允许它 @全体成员。`,
        "定时发言没能 @全体成员",
      );
    }
    return {
      ok: true,
      degraded:
        task.content.buttons.length > 0 && outcome.mode !== "markdown+keyboard",
    };
  }

  private auditFire(
    task: ScheduledAnnouncement,
    actorId: string,
    status: AuditStatus,
    reason: string,
  ): void {
    this.appendAudit(actorId, task.groupId, "announce_fire", status, reason);
  }

  private appendAudit(
    actorId: string,
    groupId: string,
    action: string,
    status: AuditStatus,
    reason: string,
  ): void {
    this.audit?.append({
      recordId: randomUUID(),
      groupId,
      actorId,
      action,
      status,
      reason,
      createdAt: this.now(),
    });
  }
}

function emptySummary(): AnnouncementRunSummary {
  return {
    fired: 0,
    sent: 0,
    failed: 0,
    degraded: 0,
    skippedDisabled: 0,
    skippedNotDue: 0,
    skippedDuplicate: 0,
    skippedRateLimited: 0,
    skippedInvalid: 0,
  };
}
