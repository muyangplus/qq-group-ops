import type { AdminApiEntityRef, AdminApiPage } from "@/api/admin/shared";
import { api } from "@/api/client";
import { query } from "@/api/query";

/** 处罚、黑名单、申诉。 */

export type AdminApiPunishmentAction = "release" | "mute" | "kick" | "blacklist";

/** 处罚记录（`/api/punishments`，只读）。 */
export interface AdminApiPunishmentItem {
  recordId: string;
  /** 短码（含 `#`）：指令层说的「处罚短码」。 */
  code: string;
  groupId: string;
  group: AdminApiEntityRef;
  userId: string;
  target: AdminApiEntityRef;
  actorId: string;
  actor: AdminApiEntityRef;
  /** `keyword` / `manual` / `card`。 */
  source: string;
  ruleReason: string;
  /** 触发消息原文；空串 = 未保留原文。 */
  messageExcerpt: string;
  /** 动作摘要（人看的）：`撤回消息 + 禁言 600 秒`。 */
  actions: string;
  detail: string;
  status: "active" | "released";
  createdAt: string;
  updatedAt: string;
}

/** 处罚动作的结果（与指令层 `/punish …` 同一服务）。 */
export interface AdminApiPunishmentActionResult {
  ok: boolean;
  /** 领域服务给的人话结果（成功摘要或失败原因）。 */
  message: string;
  punishment: AdminApiPunishmentItem;
  /** 拉黑动作：被一并移出的群数（全局拉黑会影响所有绑定群）。 */
  kickedGroups?: number;
  /** 处置即回应申诉：本次连带判定为「已通过」的申诉条数。 */
  acceptedAppeals: number;
}

/** 黑名单条目（`/api/blacklist`，只读）。 */
export interface AdminApiBlacklistEntry {
  scope: "group" | "global";
  groupId: string;
  group?: AdminApiEntityRef;
  userId: string;
  user: AdminApiEntityRef;
  reason: string;
  actorId: string;
  actor: AdminApiEntityRef;
  source: string;
  createdAt: string;
  /** 到期自动解除；永久时缺省。 */
  expiresAt?: string;
}

export interface AdminApiBlacklistView {
  groupId: string;
  group: AdminApiEntityRef;
  entries: AdminApiBlacklistEntry[];
  globalEntries: AdminApiBlacklistEntry[];
  /** `false` = 没给全局列表（权限不够）。 */
  globalVisible: boolean;
}

/** 黑名单增删的结果。 */
export interface AdminApiBlacklistResult {
  action: "add" | "remove";
  ok: boolean;
  message: string;
  scope: "group" | "global";
  groupId: string;
  userId: string;
  /** 被移出的群数（本群 0/1，全局可能多个）。 */
  kickedGroups: number;
}

/** 申诉记录（`/api/appeals`，只读）。 */
export interface AdminApiAppealItem {
  appealId: string;
  code: string;
  punishmentId: string;
  punishmentCode: string;
  /** 当时的处罚；记录已被清理时缺省。 */
  punishment?: Pick<
    AdminApiPunishmentItem,
    "actions" | "ruleReason" | "messageExcerpt" | "status" | "createdAt"
  >;
  groupId: string;
  group: AdminApiEntityRef;
  userId: string;
  appellant: AdminApiEntityRef;
  reason: string;
  status: "pending" | "accepted" | "rejected";
  reviewerId: string;
  reviewer?: AdminApiEntityRef;
  note: string;
  createdAt: string;
  reviewedAt?: string;
  /** 仅 pending 有意义：还剩多少分钟超时转派（负数 = 已超时）。 */
  holdRemainingMinutes?: number;
  overdue: boolean;
}

export interface AdminApiAppealsView {
  items: AdminApiAppealItem[];
  holdMinutes: number;
  pendingCount: number;
}

/** 申诉复核的结果。 */
export interface AdminApiAppealDecisionResult {
  appeal: AdminApiAppealItem;
  decision: "accepted" | "rejected";
  /** 人话摘要：通过时说明对处罚做了什么。 */
  message: string;
}

export const sanctionsApi = {
  /** 处罚记录（只读）：平台超管不传 group 看全量，其余人必须带 group。 */
  punishments: (params: {
    page?: number | undefined;
    pageSize?: number | undefined;
    group?: string | undefined;
    status?: string | undefined;
  } = {}): Promise<AdminApiPage<AdminApiPunishmentItem>> =>
    api.get(`/api/punishments${query(params)}`),

  /**
   * 处罚动作（本群 120；`blacklist` 的 `scope=global` 要平台超管）。
   *
   * 与机器人里的 `/punish …` 完全同源：成功后会**连带把该处罚下待处理的申诉标为已通过**，
   * 并按指令层同一条通道发通知。
   */
  punish: (
    code: string,
    action: AdminApiPunishmentAction,
    body: {
      note?: string | undefined;
      seconds?: number | undefined;
      scope?: "group" | "global" | undefined;
      reason?: string | undefined;
      days?: number | undefined;
    } = {},
  ): Promise<{ ok: boolean; result: AdminApiPunishmentActionResult }> =>
    api.post(
      `/api/punishments/${encodeURIComponent(code)}/${action}`,
      body,
    ),

  /** 黑名单（只读）：本群一组 + 全局一组（全局那组只有平台超管拿得到）。 */
  blacklist: (groupId: string): Promise<AdminApiBlacklistView> =>
    api.get<AdminApiBlacklistView>(`/api/blacklist${query({ group: groupId })}`),

  /** 加入黑名单（本群 120 / 全局 240；默认同时把人移出群）。 */
  addBlacklist: (body: {
    scope: "group" | "global";
    group?: string | undefined;
    userId: string;
    reason?: string | undefined;
    /** 几天后自动解除；不带 = 永久。 */
    days?: number | undefined;
  }): Promise<{ ok: boolean; result: AdminApiBlacklistResult }> =>
    api.post("/api/blacklist", body),

  /** 解除黑名单（本群 120 / 全局 240）。 */
  removeBlacklist: (params: {
    scope: "group" | "global";
    group?: string | undefined;
    userId: string;
  }): Promise<{ ok: boolean; result: AdminApiBlacklistResult }> =>
    api.del(
      `/api/blacklist/${encodeURIComponent(params.userId)}${query({
        scope: params.scope,
        group: params.group,
      })}`,
    ),

  /** 申诉队列（只读）。 */
  appeals: (params: {
    group?: string | undefined;
    status?: string | undefined;
  } = {}): Promise<AdminApiAppealsView> =>
    api.get<AdminApiAppealsView>(`/api/appeals${query(params)}`),

  /** 申诉复核（本群 120）：通过 = 撤销该处罚；两种结果都会私信申诉人。 */
  decideAppeal: (
    code: string,
    decision: "accept" | "reject",
    body: { note?: string | undefined } = {},
  ): Promise<{ ok: boolean; result: AdminApiAppealDecisionResult }> =>
    api.post(
      `/api/appeals/${encodeURIComponent(code)}/${decision}`,
      body,
    ),
};
