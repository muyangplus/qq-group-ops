import type { Queryable } from "../../infra/db/queryable.js";
import { mapReadableRows } from "../../infra/db/rows.js";
import type { Poll, PollVote } from "./poll.js";

export interface PollRepository {
  findPolls(): Promise<Poll[]>;
  findVotes(): Promise<PollVote[]>;
  /** 新增，或更新结束时间。 */
  savePoll(poll: Poll): Promise<void>;
  /** 每人每个投票一行：改选会覆盖原来那票。 */
  saveVote(vote: PollVote): Promise<void>;
  /** 连同选票一起删。 */
  removePoll(code: string): Promise<void>;
}

interface PollRow {
  code: string;
  group_id: string;
  title: string;
  options: string;
  created_by: string;
  created_at: string | Date;
  ends_at: string | Date;
  ended_at: string | Date | null;
}

interface PollVoteRow {
  poll_code: string;
  user_id: string;
  option_index: number | string;
  voted_at: string | Date;
}

const SELECT_POLLS_SQL = `
SELECT code, group_id, title, options, created_by, created_at, ends_at, ended_at
FROM polls
ORDER BY created_at ASC, code ASC
`.trim();

const SELECT_VOTES_SQL = `
SELECT poll_code, user_id, option_index, voted_at
FROM poll_votes
ORDER BY poll_code ASC, voted_at ASC
`.trim();

const SAVE_POLL_SQL = `
INSERT INTO polls (
  code, group_id, title, options, created_by, created_at, ends_at, ended_at
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
ON CONFLICT (code) DO UPDATE SET ended_at = EXCLUDED.ended_at
`.trim();

const SAVE_VOTE_SQL = `
INSERT INTO poll_votes (poll_code, user_id, option_index, voted_at)
VALUES ($1, $2, $3, $4)
ON CONFLICT (poll_code, user_id) DO UPDATE SET
  option_index = EXCLUDED.option_index,
  voted_at = EXCLUDED.voted_at
`.trim();

export class SqlPollRepository implements PollRepository {
  public constructor(private readonly db: Queryable) {}

  public async findPolls(): Promise<Poll[]> {
    const { rows } = await this.db.query<PollRow>(SELECT_POLLS_SQL);
    return mapReadableRows("polls", rows, (row) => ({
      code: row.code,
      groupId: row.group_id,
      title: row.title,
      options: JSON.parse(row.options) as string[],
      createdBy: row.created_by,
      createdAt: new Date(row.created_at),
      endsAt: new Date(row.ends_at),
      ...(row.ended_at ? { endedAt: new Date(row.ended_at) } : {}),
    }));
  }

  public async findVotes(): Promise<PollVote[]> {
    const { rows } = await this.db.query<PollVoteRow>(SELECT_VOTES_SQL);
    return rows.map((row) => ({
      pollCode: row.poll_code,
      userId: row.user_id,
      option: Number(row.option_index),
      votedAt: new Date(row.voted_at),
    }));
  }

  public async savePoll(poll: Poll): Promise<void> {
    await this.db.query(SAVE_POLL_SQL, [
      poll.code,
      poll.groupId,
      poll.title,
      JSON.stringify(poll.options),
      poll.createdBy,
      poll.createdAt.toISOString(),
      poll.endsAt.toISOString(),
      poll.endedAt?.toISOString() ?? null,
    ]);
  }

  public async saveVote(vote: PollVote): Promise<void> {
    await this.db.query(SAVE_VOTE_SQL, [
      vote.pollCode,
      vote.userId,
      vote.option,
      vote.votedAt.toISOString(),
    ]);
  }

  public async removePoll(code: string): Promise<void> {
    await this.db.query("DELETE FROM poll_votes WHERE poll_code = $1", [code]);
    await this.db.query("DELETE FROM polls WHERE code = $1", [code]);
  }
}
