import type { JoinListCheck } from "../../modules/join/joinListMatch.js";
import type { AdminApiEntityRef } from "../entityRef.js";

/** 待审批申请（`/api/pending`）。 */
export interface AdminApiPendingItem {
  requestId: string;
  /** 内部群 id（过滤器用的就是它）；展示请用 `group`。 */
  groupId: string;
  /** 申请人内部 openid；展示请用 `applicant`。 */
  userId: string;
  reason: string;
  createdAt: string;
  group: AdminApiEntityRef;
  applicant: AdminApiEntityRef;
  /** 申请短码（`#XXXXXX`）：一律有（申请卡发送时就分配了）。 */
  request: AdminApiEntityRef;
  /** 申请人资料摘要；没填过资料或只读巡检模式下缺省。 */
  profile?: AdminApiProfileSummary | undefined;
  /** 申请人最近一次离开这个群；没有记录时缺省。 */
  left?: AdminApiDeparture | undefined;
  /** 和本群名单核对的结果；没有名单时缺省。 */
  listCheck?: JoinListCheck | undefined;
}

export interface AdminApiDeparture {
  at: string;
  /** 是机器人移出的；为 `false` 时 QQ 没说明是自己退的还是被人移出的。 */
  byBot: boolean;
}

/** 申请人资料摘要（`/api/pending` 每项附带；学号默认脱敏）。 */
export interface AdminApiProfileSummary {
  name: string;
  /** 脱敏后的学号（中间几位用 `*`）。 */
  studentId: string;
  className: string;
  college: string;
  year: string;
}

/** 入群申请同步结果（`POST /api/join/sync`）。 */
export interface AdminApiJoinSyncResult {
  groupId: string;
  group: AdminApiEntityRef;
  /** 官方返回的申请条数。 */
  fetched: number;
  /** 同步后本群待审批条数。 */
  pending: number;
  message: string;
}

/** 通过 / 拒绝入群申请后的回执。 */
export interface AdminApiJoinDecision {
  requestId: string;
  groupId: string;
  status: string;
  message: string;
}

/** 入群申请：读端点的数据源。 */
export interface AdminApiJoinReaders {
  pending(): Promise<AdminApiPendingItem[]>;
}

/** 入群申请：写操作。 */
export interface AdminApiJoinWriters {
  approveJoin(requestId: string, actorId: string): Promise<AdminApiJoinDecision>;
  rejectJoin(
    requestId: string,
    actorId: string,
    reason: string,
  ): Promise<AdminApiJoinDecision>;
  /**
   * 同步官方入群申请队列（与指令层 `/sync` 同一服务）。
   *
   * 门槛与 `/sync` 一致：**本群审核员 120**（不是 130）—— 它只把官方队列拉下来写进待审批，
   * 不改变任何人的状态，所以比审批本身低一档。
   */
  syncJoinRequests(groupId: string, actorId: string): Promise<AdminApiJoinSyncResult>;
}
