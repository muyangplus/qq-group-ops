import type { AdminApiEntityRef, AdminApiPage } from "@/api/admin/shared";
import { api } from "@/api/client";
import { query } from "@/api/query";

/** 审计查询与 CSV 导出。 */

export interface AdminApiAuditRecord {
  recordId: string;
  /** 内部群 id；展示用 `group`。 */
  groupId: string;
  /** 操作人 openid；展示用 `actor`。 */
  actorId: string;
  action: string;
  status: string;
  reason: string;
  createdAt: string;
  /** 操作对象 openid（处罚 / 审批的目标）；平台级动作没有。 */
  targetUserId?: string;
  group: AdminApiEntityRef;
  actor: AdminApiEntityRef;
  target?: AdminApiEntityRef;
}

export const auditApi = {
  /**
   * 审计查询（只读）：群 / 操作人 / 操作对象 / 动作 / 状态 / 时间范围 + 分页。
   *
   * 操作人与操作对象按「人念得出来的名字」筛：内部 id、绑定的 QQ号、`#短码`、展示名都算命中；
   * 时间用 `YYYY-MM-DD`（本地日，`to` 含当天）或 ISO 时间，坏值服务端回 400。
   */
  audit: (params: {
    page?: number | undefined;
    pageSize?: number | undefined;
    group?: string | undefined;
    actor?: string | undefined;
    target?: string | undefined;
    action?: string | undefined;
    status?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
  } = {}): Promise<AdminApiPage<AdminApiAuditRecord>> =>
    api.get(`/api/audit${query(params)}`),

  /**
   * 审计导出 CSV 的**同源下载地址**（靠 cookie 鉴权，所以直接用 `<a href>`）。
   *
   * `full=1` 不脱敏（要平台 240），默认把 actor / target 的 openid 打码。
   */
  auditExportUrl: (params: {
    group?: string | undefined;
    full?: boolean | undefined;
  } = {}): string =>
    `/api/audit/export.csv${query({
      group: params.group,
      full: params.full === true ? "1" : undefined,
    })}`,
};
