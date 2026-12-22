import type { AdminApiAuditRecord } from "@/api/admin/audit";
import type { AdminApiPendingItem } from "@/api/admin/join";
import type {
  AdminApiAppealItem,
  AdminApiBlacklistEntry,
  AdminApiPunishmentItem,
} from "@/api/admin/sanctions";
import type { AdminApiEntityRef } from "@/api/admin/shared";
import { api } from "@/api/client";
import { query } from "@/api/query";

/** 查人：一个人在各处的记录，只含登录者够审核员（120）的群。 */

export interface AdminApiPersonMatch {
  userId: string;
  user: AdminApiEntityRef;
  pending: number;
  punishments: number;
  activePunishments: number;
  appeals: number;
  blacklisted: boolean;
  lastAt: string;
}

export interface AdminApiPersonView {
  userId: string;
  user: AdminApiEntityRef;
  pending: AdminApiPendingItem[];
  punishments: AdminApiPunishmentItem[];
  appeals: AdminApiAppealItem[];
  blacklist: AdminApiBlacklistEntry[];
  /** `false` = 看不到全局黑名单，不代表他不在里面。 */
  globalBlacklistVisible: boolean;
  /** 最近一段；总数是 `auditTotal`。 */
  audit: AdminApiAuditRecord[];
  auditTotal: number;
}

export const peopleApi = {
  /** 按 QQ号 / 昵称 / `#短码` 找人。 */
  people: (q: string): Promise<{ items: AdminApiPersonMatch[] }> =>
    api.get(`/api/people${query({ q })}`),

  person: (userId: string): Promise<AdminApiPersonView> =>
    api.get(`/api/people/${encodeURIComponent(userId)}`),
};
