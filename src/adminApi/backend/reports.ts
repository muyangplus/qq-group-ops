import { getLogger } from "../../kernel/logger.js";
import type {
  AdminApiReportsReaders,
  AdminApiReportsView,
  AdminApiReportsWriters,
} from "../contract/index.js";
import { NOTIFY_SCOPE_ALL } from "../../modules/notifications/notifications.js";
import { buildAdminApiReports, buildReportsCsv } from "../reports.js";
import { requireService, type AdminApiBackendContext } from "./context.js";

const log = getLogger("admin-api");

export function createReportsBackend(
  ctx: AdminApiBackendContext,
): AdminApiReportsReaders & AdminApiReportsWriters {
  const {
    deps,
    entities,
    audit,
    requireGroupAdmin,
    requireGlobalSuperAdmin,
  } = ctx;

  /**
   * 统计报表的**数据装配**：读端点与 CSV 导出共用一份，保证两边口径一致。
   *
   * 只读巡检模式没有内存态（审计 / 处罚 / 活动都在进程里），这里直接回 503。
   */
  const collectReports = async (options: {
    group?: string | undefined;
    days: number;
  }): Promise<AdminApiReportsView> => {
    const repository = requireService(
      deps.notificationDeliveries,
      "统计报表数据源未装配（只读巡检模式 / 缺少数据库）。",
    );
    const activities = deps.activity.listAllActivities();
    return buildAdminApiReports({
      now: new Date(),
      days: options.days,
      groupId: options.group,
      audit: deps.auditLog.all(),
      joinRequests: deps.joinAudit.listReviewed(),
      appeals: deps.appeals?.listAll() ?? [],
      memberChanges: deps.memberChanges?.listAll() ?? [],
      punishments: deps.punishments?.listAll() ?? [],
      activities,
      registrations: activities.flatMap((activity) =>
        deps.activity.listRegistrations(activity.activityId),
      ),
      waitlist: activities.flatMap((activity) =>
        deps.activity.listWaitlist(activity.activityId),
      ),
      // 「全部群」合成的小结不属于哪个群，不进按群统计
      deliveries: (
        deps.notifications?.deliverySnapshot() ?? (await repository.findAll())
      ).filter((delivery) => delivery.groupId !== NOTIFY_SCOPE_ALL),
      entities,
    });
  };

  return {
    reports: collectReports,

    /**
     * 统计报表 CSV（E5）：与页面同一份装配（`collectReports`），只是输出成长表。
     *
     * 门槛：本群 130 拿**脱敏**长表；`full=1`（追加内部群 ID 列）与不带 `group=` 的
     * 全量都要平台 240 —— CSV 会落到下载目录，暴露面比页面大一档。
     */
    exportReportsCsv: async (actorId, options) => {
      const groupId = options.group;
      if (groupId === undefined) {
        requireGlobalSuperAdmin(actorId, "导出全量报表");
      } else {
        requireGroupAdmin(actorId, groupId, "导出报表");
      }
      if (options.full) {
        requireGlobalSuperAdmin(actorId, "导出含内部群 ID 的报表");
      }
      const view = await collectReports(options);
      const csv = buildReportsCsv(view, { full: options.full });
      const rows = csv.trimEnd().split("\n").length - 1;
      audit({
        groupId: groupId ?? "",
        actorId,
        action: "admin_api:report_export",
        reason: `导出统计报表 天数=${view.range.days} 含内部群ID=${options.full ? "是" : "否"} 行=${rows}`,
      });
      log.info("admin api exported reports csv", {
        groupId: groupId ?? "all",
        actorId,
        days: view.range.days,
        full: options.full,
        rows,
      });
      return {
        filename: `report-${groupId ?? "all"}-${view.range.days}d.csv`,
        csv,
        rows,
        full: options.full,
      };
    },
  };
}
