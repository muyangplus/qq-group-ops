import { randomUUID } from "node:crypto";

import {
  AuditStatus,
  JoinRequestStatus,
} from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import { utcNow } from "../../kernel/models.js";
import type { JoinRequestRepository } from "./joinRequestRepository.js";
import { WriteQueue } from "../../infra/db/writeQueue.js";
import type { AuditLog } from "../audit/audit.js";
import { AuditLogStore } from "../audit/audit.js";

const log = getLogger("join-audit");

/** 待审批申请的默认有效期：7 天。 */
export const DEFAULT_PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1_000;
/**
 * 与官方列表对账时，申请至少存在这么久才允许判定为「官方已散失」。
 *
 * 官方列表可能有分页/滞后，刚创建不久的申请暂时不在列表里不代表已处理。
 */
export const DEFAULT_RECONCILE_MIN_AGE_MS = 60 * 60 * 1_000;
/** 自动过期时的操作人标识（写入审计，便于区分人工处理）。 */
export const EXPIRY_ACTOR_ID = "system:expired";

/**
 * 审批撞上了别的处理：正在处理中，或已经处理完。
 *
 * `message` 可以直接给人看；管理 API 据此返回 409。
 */
export class JoinReviewConflictError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "JoinReviewConflictError";
  }
}

export interface JoinRequest {
  requestId: string;
  groupId: string;
  userId: string;
  reason: string;
  status: JoinRequestStatus;
  createdAt: Date;
  reviewedAt?: Date;
  reviewerId?: string;
}

/** 一条申请怎么结束：审批与过期共用。 */
interface CloseInput {
  status: JoinRequestStatus;
  reviewerId: string;
  reason: string;
  /** 写队列里的操作名。 */
  operation: string;
  auditAction: string;
  auditStatus: AuditStatus;
}

export class JoinAuditService {
  private readonly requests = new Map<string, JoinRequest>();
  /** `requests` 里还待审批的那些：历史申请有几万条，不能每次查待审批都扫一遍。 */
  private readonly pendingById = new Map<string, JoinRequest>();
  /** 正在等官方审批接口返回的申请。 */
  private readonly reviewing = new Set<string>();
  private readonly repository: JoinRequestRepository | undefined;
  private readonly queue: WriteQueue | undefined;
  /** 待审批申请的有效期（毫秒）；0 = 不自动过期。 */
  private pendingTtlMs = DEFAULT_PENDING_TTL_MS;

  public constructor(
    private readonly auditLog: AuditLog = new AuditLogStore(),
    repository?: JoinRequestRepository,
    queue?: WriteQueue,
  ) {
    this.repository = repository;
    this.queue = repository ? (queue ?? new WriteQueue()) : undefined;
  }

  /** 设置待审批申请的有效期（毫秒）；0 表示不自动过期。 */
  public setPendingTtlMs(ttlMs: number): void {
    this.pendingTtlMs = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : 0;
  }

  public get pendingTtlMsValue(): number {
    return this.pendingTtlMs;
  }

  public get persistent(): boolean {
    return this.repository !== undefined;
  }

  /** 全局待审批条数（所有群合计，`/status proc` 诊断用）。 */
  public pendingCount(): number {
    return this.pendingById.size;
  }

  public async load(): Promise<void> {
    if (!this.repository) {
      return;
    }
    const requests = await this.repository.findAll();
    this.requests.clear();
    this.pendingById.clear();
    for (const request of requests) {
      this.store(request);
    }
  }

  public async flush(): Promise<void> {
    await this.queue?.flush();
    await this.auditLog.flush?.();
  }

  public submit(
    groupId: string,
    userId: string,
    reason = "",
    requestId: string = randomUUID(),
  ): JoinRequest {
    if (this.requests.has(requestId)) {
      throw new Error(`duplicate join request id: ${requestId}`);
    }
    const request: JoinRequest = {
      requestId,
      groupId,
      userId,
      reason,
      status: JoinRequestStatus.Pending,
      createdAt: utcNow(),
    };
    this.store(request);
    const repository = this.repository;
    if (repository) {
      this.queue?.enqueue("join-request.submit", () => repository.upsert(request));
    }
    log.debug("submitted", { requestId, groupId, userId });
    return { ...request };
  }

  public get(requestId: string): JoinRequest {
    const request = this.requests.get(requestId);
    if (!request) {
      throw new Error(`join request not found: ${requestId}`);
    }
    return { ...request };
  }

  /** 是否正在审批（官方接口还没返回）。 */
  public isReviewing(requestId: string): boolean {
    return this.reviewing.has(requestId);
  }

  /**
   * 独占一条申请执行审批。
   *
   * 官方接口返回之前，第二个审核员（或自动规则）会得到 `JoinReviewConflictError`，
   * 过期与对账也会跳过它——否则官方已通过、本地却被标成过期。
   */
  public async whileReviewing<T>(
    requestId: string,
    run: () => Promise<T>,
  ): Promise<T> {
    if (this.reviewing.has(requestId)) {
      throw new JoinReviewConflictError(
        "这条申请正在处理中（其它审核员或自动规则），请稍后刷新查看结果。",
      );
    }
    this.reviewing.add(requestId);
    try {
      return await run();
    } finally {
      this.reviewing.delete(requestId);
    }
  }

  /** 是否已经记录过该申请（用于事件重投时幂等处理）。 */
  public has(requestId: string): boolean {
    return this.requests.has(requestId);
  }

  /** 这个人最近一次入群申请被通过的时间；被邀请进群、或申请早于保留期的查不到。 */
  public lastApprovedAt(groupId: string, userId: string): Date | undefined {
    let latest: Date | undefined;
    for (const request of this.requests.values()) {
      const { reviewedAt } = request;
      if (
        request.userId === userId &&
        request.groupId === groupId &&
        request.status === JoinRequestStatus.Approved &&
        reviewedAt !== undefined &&
        (latest === undefined || reviewedAt > latest)
      ) {
        latest = reviewedAt;
      }
    }
    return latest;
  }

  public pending(groupId: string): JoinRequest[] {
    return this.listPending().filter((request) => request.groupId === groupId);
  }

  /**
   * 全局待审批列表（管理 API 的只读 / 审批端点用）。
   *
   * 查询即懒清理：过期的申请不再出现在队列、推送与统计里。调用方自己排序与分页。
   */
  public listPending(): JoinRequest[] {
    this.expireStalePending();
    return [...this.pendingById.values()].map((request) => ({ ...request }));
  }

  /** 已经通过或拒绝的申请（处理统计用；过期的不算有人处理）。 */
  public listReviewed(): JoinRequest[] {
    return [...this.requests.values()].filter(
      (request) =>
        request.status === JoinRequestStatus.Approved ||
        request.status === JoinRequestStatus.Rejected,
    );
  }

  /** 改内存的唯一入口：两张表一起更新。 */
  private store(request: JoinRequest): void {
    this.requests.set(request.requestId, request);
    if (request.status === JoinRequestStatus.Pending) {
      this.pendingById.set(request.requestId, request);
    } else {
      this.pendingById.delete(request.requestId);
    }
  }

  /**
   * 把超过 TTL 的待审批申请标记为过期（`expired`），返回条数。
   *
   * 只改状态、不删数据：`/audit` 与 `/whois` 仍能查到；`/pending`、推送与统计自动不再包含它。
   */
  public expireStalePending(now: number = Date.now()): number {
    if (this.pendingTtlMs <= 0) {
      return 0;
    }
    return this.expirePending(
      (request) => now - request.createdAt.getTime() >= this.pendingTtlMs,
      "超过待审批有效期，自动标记过期",
    );
  }

  /**
   * 与官方待审批列表对账：官方已不再返回、且已存在超过 `minAgeMs` 的本地待审批申请标记为过期。
   *
   * `minAgeMs` 用于避免官方列表分页/滞后造成误判（刚提交的申请可能暂时不在列表里）。
   */
  public expireMissingFromRemote(
    groupId: string,
    remoteRequestIds: ReadonlySet<string>,
    options: { minAgeMs?: number; now?: number } = {},
  ): number {
    const minAgeMs = options.minAgeMs ?? DEFAULT_RECONCILE_MIN_AGE_MS;
    const now = options.now ?? Date.now();
    return this.expirePending(
      (request) =>
        request.groupId === groupId &&
        !remoteRequestIds.has(request.requestId) &&
        now - request.createdAt.getTime() >= minAgeMs,
      "官方待审批列表已不再包含该申请，自动标记过期",
    );
  }

  /**
   * 官方提示「申请已经被处理」（别人在群管理后台 / 其它机器人处理了）时，把本地这条
   * **立即**标为已处理并移出待审批。
   *
   * 真机现象：机器人再点「通过」会收到 `400 申请已经被处理`，而本地一直挂在待审批里 ——
   * 这里复用对账那条路径（`expire` + 审计），只是**不等 `minAgeMs`**。
   */
  public markHandledExternally(
    requestId: string,
    reason = "官方侧提示申请已被处理，自动移出待审批",
  ): boolean {
    const request = this.requests.get(requestId);
    if (!request || request.status !== JoinRequestStatus.Pending) {
      return false;
    }
    this.expire(request, reason);
    return true;
  }

  private expirePending(
    predicate: (request: JoinRequest) => boolean,
    reason: string,
  ): number {
    const matched = [...this.pendingById.values()].filter(
      (request) => !this.reviewing.has(request.requestId) && predicate(request),
    );
    for (const request of matched) {
      this.expire(request, reason);
    }
    return matched.length;
  }

  private expire(request: JoinRequest, reason: string): void {
    this.close(request, {
      status: JoinRequestStatus.Expired,
      reviewerId: EXPIRY_ACTOR_ID,
      reason,
      operation: "join-request.expire",
      auditAction: "expire_join_request",
      auditStatus: AuditStatus.Expired,
    });
    log.info("join request expired", {
      requestId: request.requestId,
      groupId: request.groupId,
      reason,
    });
  }

  /** 结束一条待审批申请：改内存、写穿透，再记一条审计，便于 `/audit` 与 `/whois` 追溯。 */
  private close(request: JoinRequest, input: CloseInput): JoinRequest {
    const { status, reviewerId, reason } = input;
    const reviewedAt = utcNow();
    const updated: JoinRequest = { ...request, status, reviewerId, reviewedAt };
    this.store(updated);
    const repository = this.repository;
    if (repository) {
      this.queue?.enqueue(input.operation, () =>
        repository.updateStatus(
          request.requestId,
          status,
          reviewerId,
          reviewedAt,
        ),
      );
    }
    this.auditLog.append({
      recordId: randomUUID(),
      groupId: request.groupId,
      actorId: reviewerId,
      targetUserId: request.userId,
      action: input.auditAction,
      status: input.auditStatus,
      reason,
      createdAt: utcNow(),
    });
    return updated;
  }

  /**
   * 删除早于 cutoff 且已审批的申请（内存 + 数据库），返回删除条数。
   * 待审批申请永不清理，避免丢失需要处理的请求。
   */
  public async pruneReviewedOlderThan(cutoff: Date): Promise<number> {
    let removed = 0;
    for (const [requestId, request] of this.requests) {
      if (
        request.status !== JoinRequestStatus.Pending &&
        request.createdAt < cutoff
      ) {
        this.requests.delete(requestId);
        removed += 1;
      }
    }
    if (removed > 0) {
      const repository = this.repository;
      if (repository) {
        this.queue?.enqueue("join-request.prune", () =>
          repository.deleteReviewedOlderThan(cutoff),
        );
      }
    }
    return removed;
  }

  public approve(requestId: string, reviewerId: string): JoinRequest {
    return this.review(requestId, {
      status: JoinRequestStatus.Approved,
      reviewerId,
      reason: "",
      operation: "join-request.review",
      auditAction: "approve_join_request",
      auditStatus: AuditStatus.Approved,
    });
  }

  public reject(requestId: string, reviewerId: string, reason = ""): JoinRequest {
    return this.review(requestId, {
      status: JoinRequestStatus.Rejected,
      reviewerId,
      reason,
      operation: "join-request.review",
      auditAction: "reject_join_request",
      auditStatus: AuditStatus.Rejected,
    });
  }

  private review(requestId: string, input: CloseInput): JoinRequest {
    const request = this.get(requestId);
    if (request.status !== JoinRequestStatus.Pending) {
      throw new Error(`join request already reviewed: ${requestId}`);
    }
    const updated = this.close(request, input);
    log.info("reviewed", {
      requestId,
      status: input.status,
      reviewerId: input.reviewerId,
    });
    return { ...updated };
  }
}
