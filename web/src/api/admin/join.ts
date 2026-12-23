import type { AdminApiJoinListCheck } from "@/api/admin/joinList";
import type { AdminApiEntityRef, AdminApiPage } from "@/api/admin/shared";
import { api } from "@/api/client";
import { query } from "@/api/query";

/** 入群审批：待审批列表、通过 / 拒绝、同步官方队列。 */

/** 申请人资料摘要（`/api/pending` 每项附带；学号默认脱敏）。 */
export interface AdminApiProfileSummary {
  name: string;
  studentId: string;
  className: string;
  college: string;
  year: string;
}

export interface AdminApiPendingItem {
  requestId: string;
  /** 内部群 id（`?group=` 过滤器用它）；展示用 `group`。 */
  groupId: string;
  /** 申请人 openid（写端点用它）；展示用 `applicant`。 */
  userId: string;
  reason: string;
  createdAt: string;
  group: AdminApiEntityRef;
  applicant: AdminApiEntityRef;
  request: AdminApiEntityRef;
  /** 申请人资料摘要（学号已脱敏）；没填过资料时缺省。 */
  profile?: AdminApiProfileSummary;
  /** 申请人最近一次离开这个群；没有记录时缺省。 */
  left?: AdminApiDeparture;
  /** 和本群名单核对的结果；没有名单时缺省。 */
  listCheck?: AdminApiJoinListCheck;
}

export interface AdminApiDeparture {
  at: string;
  /** 是机器人移出的；为 `false` 时 QQ 没说明是自己退的还是被人移出的。 */
  byBot: boolean;
}

export interface AdminApiJoinDecision {
  requestId: string;
  groupId: string;
  status: string;
  message: string;
}

/** 入群申请同步结果（`POST /api/join/sync`）。 */
export interface AdminApiJoinSyncResult {
  groupId: string;
  group: AdminApiEntityRef;
  fetched: number;
  pending: number;
  message: string;
}

export const joinApi = {
  pending: (params: {
    page?: number | undefined;
    pageSize?: number | undefined;
    group?: string | undefined;
  } = {}): Promise<AdminApiPage<AdminApiPendingItem>> =>
    api.get(`/api/pending${query(params)}`),

  approveJoin: (requestId: string): Promise<AdminApiJoinDecision> =>
    api.post<AdminApiJoinDecision>(
      `/api/pending/${encodeURIComponent(requestId)}/approve`,
    ),

  rejectJoin: (
    requestId: string,
    reason: string,
  ): Promise<AdminApiJoinDecision> =>
    api.post<AdminApiJoinDecision>(
      `/api/pending/${encodeURIComponent(requestId)}/reject`,
      { reason },
    ),

  /** 同步官方入群申请队列（写但幂等；本群 120）。 */
  syncJoinRequests: (group: string): Promise<AdminApiJoinSyncResult> =>
    api.post<AdminApiJoinSyncResult>("/api/join/sync", { group }),
};
