import type { Queryable } from "../../infra/db/queryable.js";

/** 名单里的一个人。只存核对要用的两项，学号等其他列不进库。 */
export interface JoinListEntry {
  name: string;
  /** 名单里写的班级；没有这一列时为空字符串。 */
  className: string;
}

/** 一个群的入群名单。 */
export interface JoinList {
  groupId: string;
  entries: readonly JoinListEntry[];
  uploadedBy: string;
  uploadedAt: Date;
  /** 到这个时间就不再使用并删除。 */
  deleteAt: Date;
}

export interface JoinListRepository {
  findAll(): Promise<JoinList[]>;
  /** 整份替换。 */
  save(list: JoinList): Promise<void>;
  delete(groupId: string): Promise<void>;
}

interface JoinListRow {
  group_id: string;
  entries: string;
  uploaded_by: string;
  uploaded_at: string | Date;
  delete_at: string | Date;
}

const UPSERT_SQL = `
INSERT INTO join_lists (group_id, entries, uploaded_by, uploaded_at, delete_at)
VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (group_id) DO UPDATE SET
  entries = EXCLUDED.entries,
  uploaded_by = EXCLUDED.uploaded_by,
  uploaded_at = EXCLUDED.uploaded_at,
  delete_at = EXCLUDED.delete_at
`.trim();

/** 整份名单存成一行，替换和删除都是一条语句，不会留下半份。 */
export class SqlJoinListRepository implements JoinListRepository {
  public constructor(private readonly db: Queryable) {}

  public async findAll(): Promise<JoinList[]> {
    const { rows } = await this.db.query<JoinListRow>(
      "SELECT group_id, entries, uploaded_by, uploaded_at, delete_at FROM join_lists",
    );
    return rows.map((row) => ({
      groupId: row.group_id,
      entries: parseEntries(row.entries),
      uploadedBy: row.uploaded_by,
      uploadedAt: new Date(row.uploaded_at),
      deleteAt: new Date(row.delete_at),
    }));
  }

  public async save(list: JoinList): Promise<void> {
    await this.db.query(UPSERT_SQL, [
      list.groupId,
      JSON.stringify(
        list.entries.map(({ name, className }) => [name, className]),
      ),
      list.uploadedBy,
      list.uploadedAt.toISOString(),
      list.deleteAt.toISOString(),
    ]);
  }

  public async delete(groupId: string): Promise<void> {
    await this.db.query("DELETE FROM join_lists WHERE group_id = $1", [groupId]);
  }
}

function parseEntries(text: string): JoinListEntry[] {
  return (JSON.parse(text) as Array<[string, string]>).map(
    ([name, className]) => ({ name, className }),
  );
}
