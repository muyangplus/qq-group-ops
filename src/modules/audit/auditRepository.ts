import type { AuditRecord } from "../../kernel/models.js";
import type { AuditStatus } from "../../kernel/enums.js";
import type { Queryable } from "../../infra/db/queryable.js";
import { keepText, textSharer, type TextSharer } from "../../infra/db/rows.js";

export interface AuditRepository {
  append(record: AuditRecord): Promise<void>;
  findByGroup(groupId: string): Promise<AuditRecord[]>;
  findAll(): Promise<AuditRecord[]>;
  /** 删除早于 cutoff 的记录，用于数据保留策略。 */
  deleteOlderThan(cutoff: Date): Promise<void>;
}

interface AuditRow {
  record_id: string;
  group_id: string;
  actor_id: string;
  target_user_id: string | null;
  action: string;
  status: string;
  reason: string;
  created_at: string | Date;
}

const INSERT_SQL = `
INSERT INTO audit_records (
  record_id, group_id, actor_id, target_user_id,
  action, status, reason, created_at
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
`.trim();

const SELECT_BY_GROUP_SQL = `
SELECT record_id, group_id, actor_id, target_user_id,
       action, status, reason, created_at
FROM audit_records
WHERE group_id = $1
ORDER BY created_at DESC
`.trim();

const SELECT_ALL_SQL = `
SELECT record_id, group_id, actor_id, target_user_id,
       action, status, reason, created_at
FROM audit_records
ORDER BY created_at ASC
`.trim();

const DELETE_OLDER_THAN_SQL = `
DELETE FROM audit_records
WHERE created_at < $1
`.trim();

export class SqlAuditRepository implements AuditRepository {
  public constructor(private readonly db: Queryable) {}

  public async append(record: AuditRecord): Promise<void> {
    await this.db.query(INSERT_SQL, [
      record.recordId,
      record.groupId,
      record.actorId,
      record.targetUserId ?? null,
      record.action,
      record.status,
      record.reason,
      record.createdAt.toISOString(),
    ]);
  }

  public async findByGroup(groupId: string): Promise<AuditRecord[]> {
    const result = await this.db.query<AuditRow>(SELECT_BY_GROUP_SQL, [groupId]);
    return result.rows.map((row) => rowToAuditRecord(row));
  }

  public async findAll(): Promise<AuditRecord[]> {
    const result = await this.db.query<AuditRow>(SELECT_ALL_SQL);
    const share = textSharer();
    return result.rows.map((row) => rowToAuditRecord(row, share));
  }

  public async deleteOlderThan(cutoff: Date): Promise<void> {
    await this.db.query(DELETE_OLDER_THAN_SQL, [cutoff.toISOString()]);
  }
}

function rowToAuditRecord(row: AuditRow, share: TextSharer = keepText): AuditRecord {
  return {
    recordId: row.record_id,
    groupId: share(row.group_id),
    actorId: share(row.actor_id),
    ...(row.target_user_id ? { targetUserId: share(row.target_user_id) } : {}),
    action: share(row.action),
    status: share(row.status) as AuditStatus,
    reason: row.reason,
    createdAt:
      row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}
