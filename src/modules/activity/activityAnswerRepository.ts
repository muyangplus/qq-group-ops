import type { Queryable } from "../../infra/db/queryable.js";
import { parseStoredAnswers, type ActivityAnswer } from "./activitySignupForm.js";

/**
 * 报名附加问题的答案（`activity_answers`）。
 *
 * 按「活动 + 人」存，不挂在报名或候补行上：候补转正时答案不用搬，取消报名时整行删掉。
 */
export interface ActivityAnswerEntry {
  activityId: string;
  userId: string;
  answers: ActivityAnswer[];
}

export interface ActivityAnswerRepository {
  findAll(): Promise<ActivityAnswerEntry[]>;
  save(entry: ActivityAnswerEntry): Promise<void>;
  remove(activityId: string, userId: string): Promise<void>;
}

interface ActivityAnswerRow {
  activity_id: string;
  user_id: string;
  answers: string;
}

const UPSERT_SQL = `
INSERT INTO activity_answers (activity_id, user_id, answers, updated_at)
VALUES ($1, $2, $3, NOW())
ON CONFLICT (activity_id, user_id) DO UPDATE SET
  answers = EXCLUDED.answers,
  updated_at = NOW()
`.trim();

export class SqlActivityAnswerRepository implements ActivityAnswerRepository {
  public constructor(private readonly db: Queryable) {}

  public async findAll(): Promise<ActivityAnswerEntry[]> {
    const result = await this.db.query<ActivityAnswerRow>(
      "SELECT activity_id, user_id, answers FROM activity_answers",
    );
    return result.rows.map((row) => ({
      activityId: row.activity_id,
      userId: row.user_id,
      answers: parseStoredAnswers(row.answers),
    }));
  }

  public async save(entry: ActivityAnswerEntry): Promise<void> {
    await this.db.query(UPSERT_SQL, [
      entry.activityId,
      entry.userId,
      JSON.stringify(entry.answers),
    ]);
  }

  public async remove(activityId: string, userId: string): Promise<void> {
    await this.db.query(
      "DELETE FROM activity_answers WHERE activity_id = $1 AND user_id = $2",
      [activityId, userId],
    );
  }
}
