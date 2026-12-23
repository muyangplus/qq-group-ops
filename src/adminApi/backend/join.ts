import {
  isRateLimitedError,
  isUnknownOutcomeError,
  QQOfficialAPIError,
} from "../../infra/qq/qqOfficialError.js";
import { JoinRequestStatus } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import {
  JoinReviewConflictError,
  type JoinRequest,
} from "../../modules/join/joinAudit.js";
import type {
  AdminApiJoinReaders,
  AdminApiJoinWriters,
  AdminApiPendingItem,
  AdminApiProfileSummary,
} from "../contract/index.js";
import type { AdminApiEntities } from "../entityRef.js";
import { badRequest, conflict, notFound, qqRejected } from "../errors.js";
import { requireService, type AdminApiBackendContext } from "./context.js";

const log = getLogger("admin-api");

export function createJoinBackend(
  ctx: AdminApiBackendContext,
): AdminApiJoinReaders & AdminApiJoinWriters {
  const {
    deps,
    entities,
    audit,
    requireGroupAdmin,
    requireGroupModerator,
  } = ctx;

  /** 申请人资料摘要（学号脱敏；没填过资料就返回 undefined，界面显示「未填写」）。 */
  const profileSummary = (
    userId: string,
  ): AdminApiProfileSummary | undefined => {
    const profile = deps.userProfiles?.get(userId);
    if (!profile) {
      return undefined;
    }
    return {
      name: profile.name,
      studentId: maskStudentId(profile.studentId),
      className: profile.className,
      college: profile.college,
      year: profile.year,
    };
  };

  /** 路径参数：`#申请短码`（推荐）或完整 `request_id`。 */
  const resolveRequestId = (raw: string): string => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw badRequest("缺少申请 ID。");
    }
    const resolved = deps.shortCodes?.resolve(trimmed);
    return resolved?.kind === "join_request" ? resolved.targetId : trimmed;
  };

  const requirePending = (raw: string): JoinRequest => {
    const requestId = resolveRequestId(raw);
    let request: JoinRequest;
    try {
      request = deps.joinAudit.get(requestId);
    } catch {
      throw notFound(`找不到待审批申请 ${requestId}。`);
    }
    if (request.status !== JoinRequestStatus.Pending) {
      throw conflict("这条申请已经被处理过了（其它管理员 / 群管理后台）。");
    }
    return request;
  };

  return {
    pending: async () =>
      [...deps.joinAudit.listPending()]
        .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
        .map((request) => {
          const profile = profileSummary(request.userId);
          const left = deps.memberChanges?.lastDeparture(
            request.groupId,
            request.userId,
          );
          const listCheck = deps.joinRules?.checkList(
            request.groupId,
            request.reason,
          );
          return {
            ...pendingItemOf(request, entities),
            ...(profile !== undefined ? { profile } : {}),
            ...(left ? { left: { ...left, at: left.at.toISOString() } } : {}),
            ...(listCheck ? { listCheck } : {}),
          };
        }),

    approveJoin: async (rawRequestId, actorId) => {
      const request = requirePending(rawRequestId);
      requireGroupAdmin(actorId, request.groupId, "通过入群申请");
      await review(() =>
        deps.joinApproval.approve(request.groupId, request.requestId, actorId),
      );
      audit({
        groupId: request.groupId,
        actorId,
        action: "admin_api:approve_join",
        reason: `来源=管理后台 申请=${request.requestId}`,
        targetUserId: request.userId,
      });
      log.info("admin api approved join request", {
        groupId: request.groupId,
        actorId,
      });
      return {
        requestId: request.requestId,
        groupId: request.groupId,
        status: JoinRequestStatus.Approved,
        message: "已通过入群申请。",
      };
    },

    rejectJoin: async (rawRequestId, actorId, reason) => {
      const request = requirePending(rawRequestId);
      requireGroupAdmin(actorId, request.groupId, "拒绝入群申请");
      const trimmed =
        reason.trim() ||
        deps.joinApproval.suggestRejectReason(request.requestId);
      await review(() =>
        deps.joinApproval.reject(
          request.groupId,
          request.requestId,
          actorId,
          trimmed,
        ),
      );
      audit({
        groupId: request.groupId,
        actorId,
        action: "admin_api:reject_join",
        reason: `来源=管理后台 申请=${request.requestId}${
          trimmed.length > 0 ? ` 理由=${trimmed}` : ""
        }`,
        targetUserId: request.userId,
      });
      log.info("admin api rejected join request", {
        groupId: request.groupId,
        actorId,
        hasReason: trimmed.length > 0,
      });
      return {
        requestId: request.requestId,
        groupId: request.groupId,
        status: JoinRequestStatus.Rejected,
        message: "已拒绝入群申请。",
      };
    },

    syncJoinRequests: async (groupId, actorId) => {
      const service = requireService(
        deps.joinSync,
        "申请队列同步未装配（只读巡检模式）。",
      );
      requireGroupModerator(actorId, groupId, "同步入群申请");
      const fetched = await service.syncGroup(groupId);
      const pending = deps.joinAudit
        .listPending()
        .filter((request) => request.groupId === groupId).length;
      audit({
        groupId,
        actorId,
        action: "admin_api:join_sync",
        reason: `同步官方申请 ${fetched.length} 条（当前待审批 ${pending} 条）`,
      });
      log.info("admin api synced join requests", {
        groupId,
        actorId,
        fetched: fetched.length,
        pending,
      });
      return {
        groupId,
        group: entities.group(groupId),
        fetched: fetched.length,
        pending,
        message: `已同步 ${fetched.length} 条官方申请（当前待审批 ${pending} 条）。`,
      };
    },
  };
}

/** 撞上别人正在处理 / 已处理时返回 409，QQ 没办成时返回 424 并写明原因，其余错误原样抛出。 */
async function review(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (error instanceof JoinReviewConflictError) {
      throw conflict(error.message);
    }
    if (isRateLimitedError(error)) {
      throw qqRejected("QQ 限制了操作频率，这条还没处理，过一会儿再试。");
    }
    if (error instanceof QQOfficialAPIError) {
      throw qqRejected(`QQ 没有接受这次操作：${error.reason}`);
    }
    if (isUnknownOutcomeError(error)) {
      throw qqRejected("没等到 QQ 的回应，不确定有没有处理成功，请先从 QQ 同步再看。");
    }
    throw error;
  }
}

/** 待审批申请 → API 形状（机器人进程与只读巡检共用；资料摘要由调用方补）。 */
export function pendingItemOf(
  request: Pick<
    JoinRequest,
    "requestId" | "groupId" | "userId" | "reason" | "createdAt"
  >,
  entities: AdminApiEntities,
): AdminApiPendingItem {
  return {
    requestId: request.requestId,
    groupId: request.groupId,
    userId: request.userId,
    reason: request.reason,
    createdAt: request.createdAt.toISOString(),
    group: entities.group(request.groupId),
    applicant: entities.user(request.userId),
    request: entities.request(request.requestId),
  };
}

/**
 * 学号脱敏：留前 4 位与后 2 位，中间打码（`2212***89`）。
 *
 * 为什么默认脱敏：审批要看的是「是不是本人 / 哪个班」，完整学号属于个人信息，
 * 名单导出那条路（`?full=1`）已经有明确门槛与审计，列表页不必再摊一份。
 */
function maskStudentId(studentId: string): string {
  const trimmed = studentId.trim();
  if (trimmed.length <= 6) {
    return "*".repeat(trimmed.length);
  }
  return `${trimmed.slice(0, 4)}${"*".repeat(trimmed.length - 6)}${trimmed.slice(-2)}`;
}
