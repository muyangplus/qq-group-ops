import type { AdminApiReportsView } from "../reports.js";
import type { AdminApiCsvExport } from "./common.js";

/** 报表 CSV 的回执（与审计导出同一形状：文件名 / 内容 / 行数 / 是否含内部 ID）。 */
export type AdminApiReportCsvResult = AdminApiCsvExport;

/** 统计报表：读端点的数据源。 */
export interface AdminApiReportsReaders {
  /** 统计报表（E5）：按天/按群聚合，只读巡检模式没有内存态，不装配 → 503。 */
  reports?:
    | ((options: {
        group?: string | undefined;
        days: number;
      }) => Promise<AdminApiReportsView>)
    | undefined;
}

/** 统计报表：写操作。 */
export interface AdminApiReportsWriters {
  /**
   * 导出统计报表 CSV（E5）：本群 130 拿**脱敏**长表（群只出展示标签），
   * `full=1`（追加内部群 ID 列）与不带 `group=` 的全量都要平台超管 240，
   * 两种都写 `admin_api:report_export` 审计（与审计导出口径一致）。
   */
  exportReportsCsv(
    actorId: string,
    options: { group?: string | undefined; days: number; full: boolean },
  ): Promise<AdminApiReportCsvResult>;
}
