import type { AdminApiEntityRef } from "../entityRef.js";
import type { AdminApiAuditRecord } from "./audit.js";
import type { AdminApiBlacklistEntry } from "./blacklist.js";
import type { AdminApiPendingItem } from "./join.js";
import type { AdminApiAppealItem, AdminApiPunishmentItem } from "./sanctions.js";

/** 看的人能看到哪些群：查人时只用这些群里的记录，别的群有没有都不透露。 */
export interface AdminApiPeopleAccess {
  /** 平台超管：另外能看到全局黑名单和平台级审计。 */
  platform: boolean;
  canSee(groupId: string): boolean;
}

/** 查人的一条结果（`/api/people?q=`）。 */
export interface AdminApiPersonMatch {
  userId: string;
  user: AdminApiEntityRef;
  /** 待审批的入群申请数。 */
  pending: number;
  punishments: number;
  /** 其中还在生效的。 */
  activePunishments: number;
  appeals: number;
  blacklisted: boolean;
  /** 最近一条记录的时间。 */
  lastAt: string;
}

/** 一个人的全部记录（`/api/people/:userId`），都是新的在前。 */
export interface AdminApiPersonView {
  userId: string;
  user: AdminApiEntityRef;
  pending: AdminApiPendingItem[];
  punishments: AdminApiPunishmentItem[];
  appeals: AdminApiAppealItem[];
  blacklist: AdminApiBlacklistEntry[];
  /** `false` = 看不到全局黑名单（权限不够），不代表他不在里面。 */
  globalBlacklistVisible: boolean;
  /** 对他做过的操作，只给最近的一段；总数见 `auditTotal`。 */
  audit: AdminApiAuditRecord[];
  auditTotal: number;
}

/** 查人：读端点的数据源。 */
export interface AdminApiPeopleReaders {
  people?:
    | ((query: string, access: AdminApiPeopleAccess) => Promise<AdminApiPersonMatch[]>)
    | undefined;
  person?:
    | ((userId: string, access: AdminApiPeopleAccess) => Promise<AdminApiPersonView>)
    | undefined;
}
