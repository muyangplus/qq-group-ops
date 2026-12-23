import type { AdminApiEntityRef } from "../entityRef.js";

/** 黑名单条目（`/api/blacklist`，P1 只读）。 */
export interface AdminApiBlacklistEntry {
  scope: "group" | "global";
  /** `scope=global` 时为空串。 */
  groupId: string;
  /** `scope=global` 时不带。 */
  group?: AdminApiEntityRef | undefined;
  userId: string;
  user: AdminApiEntityRef;
  reason: string;
  actorId: string;
  actor: AdminApiEntityRef;
  /** `manual` / `keyword` / `card`。 */
  source: string;
  createdAt: string;
  /** 到期自动解除的时间；永久时不带。 */
  expiresAt?: string | undefined;
}

/** 黑名单视图：本群一组、全局一组（非平台超管看不到全局那组）。 */
export interface AdminApiBlacklistView {
  groupId: string;
  group: AdminApiEntityRef;
  entries: AdminApiBlacklistEntry[];
  globalEntries: AdminApiBlacklistEntry[];
  /** `false` = 没给全局列表（权限不够），界面要说明而不是显示成「全局没人」。 */
  globalVisible: boolean;
}

/** 黑名单增删的结果（P2 写）。 */
export interface AdminApiBlacklistResult {
  action: "add" | "remove";
  ok: boolean;
  message: string;
  scope: "group" | "global";
  /** 落库的群 id；全局为 `""`。 */
  groupId: string;
  userId: string;
  /** 被移出的群数（本群 0/1，全局可能多个）。 */
  kickedGroups: number;
}

/** 黑名单：读端点的数据源。 */
export interface AdminApiBlacklistReaders {
  blacklist?:
    | ((groupId: string, options: { includeGlobal: boolean }) => Promise<AdminApiBlacklistView>)
    | undefined;
}

/** 黑名单：写操作。 */
export interface AdminApiBlacklistWriters {
  /** 加入黑名单（本群 120 / 全局 240）；默认同时把人移出群（与 `/blacklist add` 一致）。 */
  addBlacklist(input: {
    scope: "group" | "global";
    groupId?: string | undefined;
    userId: string;
    actorId: string;
    reason?: string | undefined;
    /** 几天后自动解除；不传 = 永久。 */
    days?: number | undefined;
  }): Promise<AdminApiBlacklistResult>;
  /** 解除黑名单（本群 120 / 全局 240）。 */
  removeBlacklist(input: {
    scope: "group" | "global";
    groupId?: string | undefined;
    userId: string;
    actorId: string;
  }): Promise<AdminApiBlacklistResult>;
}
