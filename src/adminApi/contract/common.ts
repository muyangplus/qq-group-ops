/** 活动名单 CSV。 */
export interface AdminApiCsvExport {
  filename: string;
  csv: string;
  rows: number;
  /** 是否含学号 / 班级 / 学院等隐私列。 */
  full: boolean;
}

/** 权限拒绝的审计输入（只读端点与写端点共用一种形状）。 */
export interface AdminApiDeniedInput {
  actorId: string;
  /** 路由模板，例如 `GET /api/audit`。 */
  route: string;
  reason: string;
  /** 相关群；平台级动作为空串。 */
  groupId: string;
}

/** 只读范围：平台档 + 各群的生效档位（`describePermissions` 的输出形状）。 */
export interface AdminApiReadAccess {
  platformLevel: number;
  groups: Array<{ groupId: string; level: number }>;
}
