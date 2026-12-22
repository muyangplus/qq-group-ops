/** 别名表条目（P2 写，平台超管 240）。 */
export interface AdminApiAliasItem {
  alias: string;
  target: string;
  /** 自动判定的类型：`class` 班级 / `college` 学院 / `major` 专业。 */
  kind: string;
}

/** 别名表写操作的结果（回整表，界面直接替换）。 */
export interface AdminApiAliasResult {
  ok: boolean;
  message: string;
  aliases: AdminApiAliasItem[];
}

/** 班级 / 学院 / 专业别名：读端点的数据源。 */
export interface AdminApiAliasesReaders {
  /** 别名表（`/api/aliases`，平台超管 240）。 */
  aliases?: (() => Promise<AdminApiAliasItem[]>) | undefined;
}

/** 班级 / 学院 / 专业别名：写操作。 */
export interface AdminApiAliasesWriters {
  /** 维护别名表（平台超管 240；类型由服务自动判定，与 `/alias set` 一致）。 */
  setAlias(input: {
    alias: string;
    target: string;
    actorId: string;
  }): Promise<AdminApiAliasResult>;
  /** 删除别名（平台超管 240）；不存在时按「没这条」如实回。 */
  removeAlias(input: { alias: string; actorId: string }): Promise<AdminApiAliasResult>;
}
