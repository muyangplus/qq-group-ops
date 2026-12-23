import type { AdminApiEntityRef } from "@/api/admin/shared";
import { api } from "@/api/client";
import { query } from "@/api/query";

/** 入群名单：导入以后只能看到数量，读不出里面的人。 */

export interface JoinListEntry {
  name: string;
  className: string;
}

export interface AdminApiJoinList {
  total: number;
  /** 每个班多少人；没写班级的 `className` 是空字符串。 */
  classes: Array<{ className: string; count: number }>;
  uploadedBy: AdminApiEntityRef;
  uploadedAt: string;
  deleteAt: string;
}

export interface AdminApiJoinListView {
  groupId: string;
  list: AdminApiJoinList | null;
  maxEntries: number;
  maxKeepDays: number;
}

export interface AdminApiJoinListResult extends AdminApiJoinListView {
  message: string;
}

/** 申请和名单核对的结果。 */
export interface AdminApiJoinListCheck {
  outcome: "matched" | "class_mismatch" | "class_unknown" | "not_found" | "unreadable";
  /** 名单里不止一个人叫这个名字。 */
  sameName: boolean;
}

export const joinListApi = {
  joinList: (group: string): Promise<AdminApiJoinListView> =>
    api.get(`/api/join/list${query({ group })}`),

  /** 整份替换。 */
  importJoinList: (
    group: string,
    entries: JoinListEntry[],
    keepDays: number,
  ): Promise<AdminApiJoinListResult> =>
    api.put("/api/join/list", { group, entries, keepDays }),

  /** 从现在起再保留几天。 */
  keepJoinList: (group: string, keepDays: number): Promise<AdminApiJoinListResult> =>
    api.put("/api/join/list/expiry", { group, keepDays }),

  removeJoinList: (group: string): Promise<AdminApiJoinListResult> =>
    api.del(`/api/join/list${query({ group })}`),
};
