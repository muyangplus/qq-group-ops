import type { QQOfficialAPI } from "../../infra/qq/qqOfficial.js";
import { parseJoinVerifyInfo } from "../../infra/qq/joinVerifyInfo.js";
import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";
import type { JoinAuditService, JoinRequest } from "./joinAudit.js";

const log = getLogger("join-sync");

/** 两次同步同一群的最小间隔，避免频繁调用官方接口。 */
export const DEFAULT_SYNC_INTERVAL_MS = 30_000;

/** 同步时才发现的申请（事件丢失，或机器人离线期间提交的）。 */
export interface DiscoveredJoinRequest {
  request: JoinRequest;
  applicantName?: string | undefined;
  questions: readonly string[];
}

export interface JoinRequestSyncOptions {
  /** 每发现一条新申请调用一次（按规则处理、按需推送）；失败只记日志，申请仍在待审批里。 */
  onDiscovered?: (found: DiscoveredJoinRequest) => Promise<unknown>;
  /** 列表里每个申请人都调用一次（含已入队的）：昵称只有这里和事件里有。 */
  onApplicantSeen?: ((userId: string, nickname: string | undefined) => void) | undefined;
  minIntervalMs?: number;
  clock?: () => number;
}

/**
 * 从官方接口拉取待审批入群申请，补齐事件丢失的情况。
 *
 * 事件（GROUP_JOIN_REQUEST）正常情况下会实时推送，但机器人离线期间、
 * 或事件丢失时本地队列会缺失申请；该服务用于按需补齐，并对同一群做节流。
 */
export class JoinRequestSyncService {
  private readonly lastSyncAt = new Map<string, number>();
  private readonly minIntervalMs: number;
  private readonly clock: () => number;
  private readonly onDiscovered: JoinRequestSyncOptions["onDiscovered"];
  private readonly onApplicantSeen: JoinRequestSyncOptions["onApplicantSeen"];

  public constructor(
    private readonly api: QQOfficialAPI,
    private readonly joinAudit: JoinAuditService,
    options: JoinRequestSyncOptions = {},
  ) {
    this.minIntervalMs = options.minIntervalMs ?? DEFAULT_SYNC_INTERVAL_MS;
    this.clock = options.clock ?? Date.now;
    this.onDiscovered = options.onDiscovered;
    this.onApplicantSeen = options.onApplicantSeen;
  }

  /** 距离下次允许同步还剩多少毫秒；0 表示可以立即同步。 */
  public cooldownMs(groupId: string): number {
    const last = this.lastSyncAt.get(groupId);
    if (last === undefined) {
      return 0;
    }
    return Math.max(0, this.minIntervalMs - (this.clock() - last));
  }

  public async syncGroup(groupId: string): Promise<JoinRequest[]> {
    const remaining = this.cooldownMs(groupId);
    if (remaining > 0) {
      throw new Error(
        `同步过于频繁，请 ${Math.ceil(remaining / 1_000)} 秒后再试`,
      );
    }
    this.lastSyncAt.set(groupId, this.clock());

    let truncated = false;
    const rawRequests = await this.api.getJoinRequests(groupId, {
      onTruncated: () => {
        truncated = true;
      },
    });
    log.debug("sync start", { groupId, remoteCount: rawRequests.length });
    const discovered: DiscoveredJoinRequest[] = [];
    const remoteIds = new Set<string>();
    for (const item of rawRequests) {
      const requestId = firstString(
        item,
        "join_request_id",
        "request_id",
        "id",
        "flag",
      );
      const userId = firstString(
        item,
        "member_openid",
        "user_id",
        "user_openid",
      );
      if (!requestId || !userId) {
        continue;
      }
      remoteIds.add(requestId);
      const applicantName = firstString(item, "username");
      this.onApplicantSeen?.(userId, applicantName);
      if (this.joinAudit.has(requestId)) {
        continue;
      }
      const verify = parseJoinVerifyInfo(item.verify_info);
      const reason =
        firstString(item, "reason", "comment") ?? verify.answer ?? "";
      discovered.push({
        request: this.joinAudit.submit(groupId, userId, reason, requestId),
        applicantName,
        questions: verify.questions,
      });
    }
    // 对账：官方列表已不再返回、且已存在一段时间的本地待审批申请 → 标记过期。
    // 列表没拉完时不能对账：没看到不等于官方没有。
    if (truncated) {
      log.warn("join request list truncated, reconcile skipped", {
        groupId,
        remoteCount: rawRequests.length,
      });
    }
    const expired = truncated
      ? 0
      : this.joinAudit.expireMissingFromRemote(groupId, remoteIds);
    for (const found of discovered) {
      await this.announce(found);
    }
    const pending = this.joinAudit.pending(groupId);
    log.info("sync done", {
      groupId,
      remoteCount: rawRequests.length,
      added: discovered.length,
      expired,
      pending: pending.length,
    });
    return pending;
  }

  private async announce(found: DiscoveredJoinRequest): Promise<void> {
    try {
      await this.onDiscovered?.(found);
    } catch (error) {
      log.warn("process discovered join request failed", {
        groupId: found.request.groupId,
        requestId: found.request.requestId,
        error: formatError(error),
      });
    }
  }
}

function firstString(
  item: Record<string, unknown>,
  ...keys: string[]
): string | undefined {
  for (const key of keys) {
    const value = item[key];
    if (value === undefined || value === null) {
      continue;
    }
    const text = String(value).trim();
    if (text.length > 0) {
      return text;
    }
  }
  return undefined;
}
