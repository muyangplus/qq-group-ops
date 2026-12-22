import type { AdminApiEntityRef } from "../entityRef.js";
import type { AdminApiCsvExport } from "./common.js";

export interface AdminApiAuditRecord {
  recordId: string;
  /** 内部群 id（过滤器用的就是它）；展示请用 `group`。 */
  groupId: string;
  /** 操作人内部 id；展示请用 `actor`。 */
  actorId: string;
  action: string;
  status: string;
  reason: string;
  createdAt: string;
  /** 操作对象（处罚 / 审批的目标）；平台级动作没有。 */
  targetUserId?: string | undefined;
  group: AdminApiEntityRef;
  actor: AdminApiEntityRef;
  target?: AdminApiEntityRef | undefined;
}

/** 审计数据源：入口用仓储实现（`persistence.audit.findAll()`）。 */
export interface AdminApiAuditReader {
  list(): Promise<AdminApiAuditRecord[]>;
}

/** 审计：写操作。 */
export interface AdminApiAuditWriters {
  /** 导出审计记录 CSV（与 `/export audit` 同口径：本群 130；平台 240 可导出全量）。 */
  exportAuditCsv(
    actorId: string,
    options: { group?: string | undefined; full: boolean },
  ): Promise<AdminApiCsvExport>;
}
