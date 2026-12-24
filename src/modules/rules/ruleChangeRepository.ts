import type { Queryable } from "../../infra/db/queryable.js";
import { mapReadableRows } from "../../infra/db/rows.js";
import type { RuleFieldChange } from "./groupConfig.js";

/** 一次规则改动：一起改的几个字段算一次。 */
export interface RuleChange {
  changeId: string;
  /** `__default__` 是全局规则。 */
  groupId: string;
  /** 空串 = 不知道是谁。 */
  actorId: string;
  at: Date;
  /** 这次是把哪条改动改回去；空串 = 普通改动。 */
  revertOf: string;
  fields: readonly RuleFieldChange[];
}

export interface RuleChangeRepository {
  /** 按时间从早到晚。 */
  findAll(): Promise<RuleChange[]>;
  save(change: RuleChange): Promise<void>;
  remove(changeId: string): Promise<void>;
  deleteOlderThan(cutoff: Date): Promise<void>;
}

interface RuleChangeRow {
  change_id: string;
  group_id: string;
  actor_id: string;
  fields: string;
  revert_of: string;
  created_at: string | Date;
}

const SELECT_SQL = `
SELECT change_id, group_id, actor_id, fields, revert_of, created_at
FROM rule_changes
ORDER BY created_at ASC
`.trim();

const INSERT_SQL = `
INSERT INTO rule_changes (change_id, group_id, actor_id, fields, revert_of, created_at)
VALUES ($1, $2, $3, $4, $5, $6)
`.trim();

export class SqlRuleChangeRepository implements RuleChangeRepository {
  public constructor(private readonly db: Queryable) {}

  public async findAll(): Promise<RuleChange[]> {
    const { rows } = await this.db.query<RuleChangeRow>(SELECT_SQL);
    return mapReadableRows("rule_changes", rows, (row) => ({
      changeId: row.change_id,
      groupId: row.group_id,
      actorId: row.actor_id,
      at: new Date(row.created_at),
      revertOf: row.revert_of,
      fields: JSON.parse(row.fields) as RuleFieldChange[],
    }));
  }

  public async save(change: RuleChange): Promise<void> {
    await this.db.query(INSERT_SQL, [
      change.changeId,
      change.groupId,
      change.actorId,
      JSON.stringify(change.fields),
      change.revertOf,
      change.at.toISOString(),
    ]);
  }

  public async remove(changeId: string): Promise<void> {
    await this.db.query("DELETE FROM rule_changes WHERE change_id = $1", [changeId]);
  }

  public async deleteOlderThan(cutoff: Date): Promise<void> {
    await this.db.query("DELETE FROM rule_changes WHERE created_at < $1", [
      cutoff.toISOString(),
    ]);
  }
}
