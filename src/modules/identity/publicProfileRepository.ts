import type { Queryable } from "../../infra/db/queryable.js";

/** 官方事件里带出来的公开资料：QQ 昵称与头像地址。 */
export interface PublicProfile {
  userId: string;
  nickname: string;
  /** 官方给的头像地址；没给就是空串，展示时按 openid 拼。 */
  avatarUrl: string;
  /** 最近一次见到这个人（按天更新，不是每条消息都写）。 */
  seenAt: Date;
}

export interface PublicProfileRepository {
  findAll(): Promise<PublicProfile[]>;
  save(profile: PublicProfile): Promise<void>;
  removeSeenBefore(cutoff: Date): Promise<void>;
}

interface PublicProfileRow {
  user_id: string;
  nickname: string;
  avatar_url: string;
  seen_at: string | Date;
}

const SELECT_ALL_SQL = `
SELECT user_id, nickname, avatar_url, seen_at
FROM user_public_profiles
ORDER BY user_id ASC
`.trim();

const UPSERT_SQL = `
INSERT INTO user_public_profiles (user_id, nickname, avatar_url, seen_at)
VALUES ($1, $2, $3, $4)
ON CONFLICT (user_id) DO UPDATE SET
  nickname = EXCLUDED.nickname,
  avatar_url = EXCLUDED.avatar_url,
  seen_at = EXCLUDED.seen_at
`.trim();

const PRUNE_SQL = "DELETE FROM user_public_profiles WHERE seen_at < $1";

export class SqlPublicProfileRepository implements PublicProfileRepository {
  public constructor(private readonly db: Queryable) {}

  public async findAll(): Promise<PublicProfile[]> {
    const result = await this.db.query<PublicProfileRow>(SELECT_ALL_SQL);
    return result.rows.map((row) => ({
      userId: row.user_id,
      nickname: row.nickname,
      avatarUrl: row.avatar_url,
      seenAt: new Date(row.seen_at),
    }));
  }

  public async save(profile: PublicProfile): Promise<void> {
    await this.db.query(UPSERT_SQL, [
      profile.userId,
      profile.nickname,
      profile.avatarUrl,
      profile.seenAt.toISOString(),
    ]);
  }

  public async removeSeenBefore(cutoff: Date): Promise<void> {
    await this.db.query(PRUNE_SQL, [cutoff.toISOString()]);
  }
}
