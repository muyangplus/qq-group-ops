import type { JoinListEntry } from "../../modules/join/joinListRepository.js";
import type { AdminApiEntityRef } from "../entityRef.js";

/**
 * 入群名单的概况（`GET /api/join/list`）。
 *
 * 只有数量：导入以后，没有接口能把名单里的人再读出来。
 */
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
  /** 没有名单（没导入、已到期、已删除）时为 `null`。 */
  list: AdminApiJoinList | null;
  maxEntries: number;
  maxKeepDays: number;
}

export interface AdminApiJoinListResult extends AdminApiJoinListView {
  message: string;
}

export interface AdminApiJoinListReaders {
  /** 只读巡检进程不装配。 */
  joinList?: ((groupId: string) => AdminApiJoinListView) | undefined;
}

export interface AdminApiJoinListWriters {
  /** 整份替换。 */
  replaceJoinList(input: {
    groupId: string;
    entries: readonly JoinListEntry[];
    keepDays: number;
    actorId: string;
  }): Promise<AdminApiJoinListResult>;
  /** 从现在起再保留几天。 */
  keepJoinList(input: {
    groupId: string;
    keepDays: number;
    actorId: string;
  }): Promise<AdminApiJoinListResult>;
  removeJoinList(input: {
    groupId: string;
    actorId: string;
  }): Promise<AdminApiJoinListResult>;
}
