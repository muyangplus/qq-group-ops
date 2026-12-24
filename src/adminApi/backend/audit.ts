import { getLogger } from "../../kernel/logger.js";
import type { AuditRecord } from "../../kernel/models.js";
import type { AdminApiAuditRecord, AdminApiAuditWriters } from "../contract/index.js";
import { selectAuditRecords } from "../auditFilters.js";
import type { AdminApiEntities, AdminApiEntityRef } from "../entityRef.js";
import { requireService, sliceOf, type AdminApiBackendContext } from "./context.js";
import type { AdminApiBackend } from "./types.js";

const log = getLogger("admin-api");

export function createAuditBackend(
  ctx: AdminApiBackendContext,
): AdminApiAuditWriters &
  Pick<AdminApiBackend, "audit" | "auditPage" | "auditDenied"> {
  const {
    deps,
    entities,
    audit,
    requireGroupAdmin,
    requireGlobalSuperAdmin,
  } = ctx;

  return {
    audit: async () =>
      latestFirst(deps.auditLog.all()).map((record) =>
        auditRecordOf(record, entities),
      ),

    auditPage: async (filters, range) => {
      // 同一个人有很多条记录，展示信息只换算一次
      const users = new Map<string, AdminApiEntityRef>();
      const userOf = (userId: string): AdminApiEntityRef => {
        let user = users.get(userId);
        if (!user) {
          user = entities.user(userId);
          users.set(userId, user);
        }
        return user;
      };
      const records = selectAuditRecords(deps.auditLog.all(), filters, {
        actor: (record) => userOf(record.actorId),
        target: (record) =>
          record.targetUserId === undefined
            ? undefined
            : userOf(record.targetUserId),
      });
      return sliceOf(latestFirst(records), range, (record) =>
        auditRecordOf(record, entities),
      );
    },

    auditDenied: (input) => {
      audit({
        groupId: input.groupId,
        actorId: input.actorId,
        action: "admin_api:denied",
        ok: false,
        reason: `${input.route} ${input.reason}`,
      });
      log.warn("admin api access denied", {
        actorId: input.actorId,
        route: input.route,
        reason: input.reason,
        groupId: input.groupId,
      });
    },

    exportAuditCsv: async (actorId, options) => {
      const service = requireService(
        deps.exportService,
        "审计导出未装配（只读巡检模式）。",
      );
      const groupId = options.group;
      if (groupId === undefined) {
        requireGlobalSuperAdmin(actorId, "导出全量审计");
      } else {
        requireGroupAdmin(actorId, groupId, "导出审计记录");
      }
      // `full=1` = 导出**完整 openid**（不脱敏）：指令层 `/export audit` 永远脱敏、最多 50 条，
      // 这里更进一步，所以单独抬到平台超管 240 —— CSV 会落到下载目录，暴露面比页面大一档。
      if (options.full) {
        requireGlobalSuperAdmin(actorId, "导出未脱敏审计记录");
      }
      const records = deps.auditLog
        .all()
        .filter((record) => groupId === undefined || record.groupId === groupId);
      // 领域层自己按「本群 130」再校验一次（平台导出时 groupId=""，240 折算成 140 同样过），
      // 并写一条 `export_audit_records` 审计 —— 与指令层 `/export audit` 同一实现。
      const csv = service.exportAuditRecordsCsv(
        actorId,
        groupId ?? "",
        records,
        !options.full,
      );
      audit({
        groupId: groupId ?? "",
        actorId,
        action: "admin_api:audit_export",
        reason: `导出审计 行=${records.length} 含隐私=${options.full ? "是" : "否"}`,
      });
      log.info("admin api exported audit csv", {
        groupId: groupId ?? "all",
        actorId,
        rows: records.length,
        full: options.full,
      });
      return {
        filename: `audit-${groupId ?? "all"}.csv`,
        csv,
        rows: records.length,
        full: options.full,
      };
    },
  };
}

/** 新 → 旧；同一时刻的保持写入顺序。 */
function latestFirst(records: readonly AuditRecord[]): AuditRecord[] {
  return [...records].sort(
    (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
  );
}

/** 审计记录 → API 形状（机器人进程与只读巡检共用）。 */
export function auditRecordOf(
  record: AuditRecord,
  entities: AdminApiEntities,
): AdminApiAuditRecord {
  return {
    recordId: record.recordId,
    groupId: record.groupId,
    actorId: record.actorId,
    action: record.action,
    status: record.status,
    reason: record.reason,
    createdAt: record.createdAt.toISOString(),
    group: entities.group(record.groupId),
    // 操作人可能是机器人自己（actorId = "bot"）或机器令牌（`machine:xxx`），
    // 它们没有绑定号也没有短码，展示层会自动退回截断后的 id。
    actor: entities.user(record.actorId),
    ...(record.targetUserId !== undefined
      ? {
          targetUserId: record.targetUserId,
          target: entities.user(record.targetUserId),
        }
      : {}),
  };
}
