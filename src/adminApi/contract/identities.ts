import type { AdminApiEntityRef } from "../entityRef.js";

/** 一条身份映射（`GET /api/identities`，平台超管 240）。 */
export interface AdminApiIdentityItem {
  /** 内部 ID（openid / group_openid）。 */
  officialId: string;
  /** 展示信息：QQ号 / 群号（`externalId` 与它同源，另给一份方便脚本直接读）。 */
  entity: AdminApiEntityRef;
  externalId: string;
  /** 首次绑定 / 最近改绑；老库或纯内存实现没有这两列时缺省。 */
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
}

/** 身份映射总览（只读；`/bind user|groupid` 的**写**不搬）。 */
export interface AdminApiIdentitiesView {
  users: AdminApiIdentityItem[];
  groups: AdminApiIdentityItem[];
}

/** 身份映射：读端点的数据源。 */
export interface AdminApiIdentitiesReaders {
  /** 身份映射只读（`GET /api/identities`，平台超管 240）。 */
  identities?: (() => Promise<AdminApiIdentitiesView>) | undefined;
}
