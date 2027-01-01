import type { Queryable } from "../../infra/db/queryable.js";
import { textSharer } from "../../infra/db/rows.js";

/** `leave` 是 QQ 通知的离开，分不清自己退还是被人移出；`removed` 是机器人自己移出的。 */
export type MemberChangeKind = "join" | "leave" | "removed";

/** 一次进群或离群。 */
export interface MemberChange {
  groupId: string;
  userId: string;
  kind: MemberChangeKind;
  at: Date;
}

export interface MemberChangeRepository {
  /** 按时间从早到晚。 */
  findAll(): Promise<MemberChange[]>;
  save(change: MemberChange): Promise<void>;
  deleteOlderThan(cutoff: Date): Promise<void>;
}

interface MemberChangeRow {
  group_id: string;
  user_id: string;
  kind: MemberChangeKind;
  at: string | Date;
}

const SELECT_SQL = `
SELECT group_id, user_id, kind, at
FROM group_member_changes
ORDER BY at ASC
`.trim();

const INSERT_SQL = `
INSERT INTO group_member_changes (group_id, user_id, kind, at)
VALUES ($1, $2, $3, $4)
ON CONFLICT (group_id, user_id, at, kind) DO NOTHING
`.trim();

export class SqlMemberChangeRepository implements MemberChangeRepository {
  public constructor(private readonly db: Queryable) {}

  public async findAll(): Promise<MemberChange[]> {
    const { rows } = await this.db.query<MemberChangeRow>(SELECT_SQL);
    const share = textSharer();
    return rows.map((row) => ({
      groupId: share(row.group_id),
      userId: share(row.user_id),
      kind: share(row.kind),
      at: new Date(row.at),
    }));
  }

  public async save(change: MemberChange): Promise<void> {
    await this.db.query(INSERT_SQL, [
      change.groupId,
      change.userId,
      change.kind,
      change.at.toISOString(),
    ]);
  }

  public async deleteOlderThan(cutoff: Date): Promise<void> {
    await this.db.query("DELETE FROM group_member_changes WHERE at < $1", [
      cutoff.toISOString(),
    ]);
  }
}
