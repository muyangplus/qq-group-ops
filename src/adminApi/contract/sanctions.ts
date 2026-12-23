import type { AdminApiEntityRef } from "../entityRef.js";
import type { AdminApiRange, AdminApiSlice } from "./common.js";

/** 处罚记录（`/api/punishments`，P1 只读）：与指令层 `/punish list` 同一份数据。 */
export interface AdminApiPunishmentItem {
  /** 内部 id。 */
  recordId: string;
  /** 短码（含 `#`）：指令层说的「处罚短码」就是它。 */
  code: string;
  groupId: string;
  group: AdminApiEntityRef;
  /** 被处罚人 openid；展示用 `target`。 */
  userId: string;
  target: AdminApiEntityRef;
  /** 执行者：`bot` / `bot:auto` / 审核员 userId；展示用 `actor`。 */
  actorId: string;
  actor: AdminApiEntityRef;
  /** 来源：`keyword` / `manual` / `card`。 */
  source: string;
  ruleReason: string;
  /** 触发消息原文（已压成单行并截断）；空串 = 未保留原文。 */
  messageExcerpt: string;
  /** 动作摘要（人看的）：`撤回+禁言 600 秒`、`警告` … */
  actions: string;
  /** 各动作执行结果（`recall+mute+warn`、`mute_failed` …）。 */
  detail: string;
  status: "active" | "released";
  createdAt: string;
  updatedAt: string;
}

/**
 * 处罚动作的结果（P2 写）。
 *
 * 动作本身与指令层 `/punish release|mute|kick|blacklist` 完全同源（同一个领域服务），
 * 因此**通知话术、官方调用、审计口径都一致**；这里只把结果整理成结构化响应。
 */
export interface AdminApiPunishmentActionResult {
  ok: boolean;
  /** 领域服务给的人话结果（成功摘要或失败原因）。 */
  message: string;
  punishment: AdminApiPunishmentItem;
  /** 拉黑动作：被一并移出的群数（全局拉黑会影响所有绑定群）。 */
  kickedGroups?: number | undefined;
  /** 处置即回应申诉：本次连带判定为「已通过」的申诉条数。 */
  acceptedAppeals: number;
}

/** 申诉记录（`/api/appeals`，P1 只读）。 */
export interface AdminApiAppealItem {
  appealId: string;
  /** 申诉短码（含 `#`）。 */
  code: string;
  /** 关联处罚的内部 id 与短码。 */
  punishmentId: string;
  punishmentCode: string;
  /** 当时的处罚：复核时要对着它看；记录已被清理时缺省。 */
  punishment?:
    | Pick<
        AdminApiPunishmentItem,
        "actions" | "ruleReason" | "messageExcerpt" | "status" | "createdAt"
      >
    | undefined;
  groupId: string;
  group: AdminApiEntityRef;
  /** 申诉人（被处罚人）openid；展示用 `appellant`。 */
  userId: string;
  appellant: AdminApiEntityRef;
  reason: string;
  status: "pending" | "accepted" | "rejected";
  /** 处理人；未处理为空串。 */
  reviewerId: string;
  reviewer?: AdminApiEntityRef | undefined;
  note: string;
  createdAt: string;
  reviewedAt?: string | undefined;
  /** 仅 `pending` 有意义：距离超时转派还有多少分钟（负数 = 已超时）。 */
  holdRemainingMinutes?: number | undefined;
  overdue: boolean;
}

export interface AdminApiAppealsView {
  items: AdminApiAppealItem[];
  /** 申诉超时转派的时限（`APPEAL_HOLD_MINUTES`）。 */
  holdMinutes: number;
  pendingCount: number;
}

/** 申诉复核的结果（P2 写）。 */
export interface AdminApiAppealDecisionResult {
  appeal: AdminApiAppealItem;
  decision: "accepted" | "rejected";
  /** 人话摘要：通过时说明对处罚做了什么（撤销了哪几项）。 */
  message: string;
}

/** 处罚 / 申诉的筛选；都不给就是全部。 */
export interface AdminApiSanctionsFilter {
  group?: string | undefined;
  status?: string | undefined;
  /** 当事人的内部 id（「查人」用）。 */
  userId?: string | undefined;
}

/** 处罚与申诉：读端点的数据源。 */
export interface AdminApiSanctionsReaders {
  /**
   * P1 只读补齐（未装配时对应端点回 503；只读巡检模式下部分实现）。
   *
   * 口径统一：**平台超管不传 `group` 看全量，其余人必须带 `group` 且按本群档位判**。
   */
  punishments?:
    | ((options: AdminApiSanctionsFilter) => Promise<AdminApiPunishmentItem[]>)
    | undefined;
  /** 处罚列表的一页；没提供时由路由对 `punishments` 的结果切页。 */
  punishmentPage?:
    | ((
        options: AdminApiSanctionsFilter,
        range: AdminApiRange,
      ) => Promise<AdminApiSlice<AdminApiPunishmentItem>>)
    | undefined;
  appeals?:
    | ((options: AdminApiSanctionsFilter) => Promise<AdminApiAppealsView>)
    | undefined;
}

/** 处罚与申诉：写操作。 */
export interface AdminApiSanctionsWriters {
  /**
   * 处罚动作（与指令层 `/punish release|mute|kick|blacklist` 同一服务、同一门槛 120）。
   *
   * 成功后**连带把该处罚下待处理的申诉标为已通过**（与指令层一致：处置即回应申诉）；
   * `scope=global` 的拉黑要平台超管 240。
   */
  punish(input: {
    code: string;
    action: "release" | "mute" | "kick" | "blacklist";
    actorId: string;
    note?: string | undefined;
    seconds?: number | undefined;
    scope?: "group" | "global" | undefined;
    reason?: string | undefined;
    /** 拉黑几天；不传 = 永久。 */
    days?: number | undefined;
  }): Promise<AdminApiPunishmentActionResult>;
  /**
   * 申诉复核（本群 120）。
   *
   * **通过 = 撤销该处罚**（`PunishmentService.release`，逐项撤销：禁言解除 / 拉黑解除等，
   * 撤回与踢出不可逆）；通过或驳回都会私信申诉人（`ModerationNotifier`，与指令层同一条通道）。
   */
  decideAppeal(input: {
    code: string;
    decision: "accepted" | "rejected";
    actorId: string;
    note?: string | undefined;
  }): Promise<AdminApiAppealDecisionResult>;
}
