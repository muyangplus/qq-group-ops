import type { Queryable } from "../../infra/db/queryable.js";
import type {
  FeedbackKind,
  FeedbackStatus,
  FeedbackTicket,
} from "./feedback.js";

export interface FeedbackRepository {
  findAll(): Promise<FeedbackTicket[]>;
  save(ticket: FeedbackTicket): Promise<void>;
  remove(code: string): Promise<void>;
}

interface TicketRow {
  code: string;
  group_id: string;
  user_id: string;
  kind: string;
  target_qq: string;
  target_user_id: string | null;
  content: string;
  status: string;
  handler_id: string | null;
  note: string;
  created_at: string | Date;
  handled_at: string | Date | null;
}

const SELECT_SQL = `
SELECT code, group_id, user_id, kind, target_qq, target_user_id, content,
       status, handler_id, note, created_at, handled_at
FROM feedback_tickets
ORDER BY created_at ASC, code ASC
`.trim();

const SAVE_SQL = `
INSERT INTO feedback_tickets (
  code, group_id, user_id, kind, target_qq, target_user_id, content,
  status, handler_id, note, created_at, handled_at
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
ON CONFLICT (code) DO UPDATE SET
  status = EXCLUDED.status,
  handler_id = EXCLUDED.handler_id,
  note = EXCLUDED.note,
  handled_at = EXCLUDED.handled_at
`.trim();

export class SqlFeedbackRepository implements FeedbackRepository {
  public constructor(private readonly db: Queryable) {}

  public async findAll(): Promise<FeedbackTicket[]> {
    const { rows } = await this.db.query<TicketRow>(SELECT_SQL);
    return rows.map((row) => ({
      code: row.code,
      groupId: row.group_id,
      userId: row.user_id,
      kind: kindOf(row.kind),
      targetQq: row.target_qq,
      targetUserId: row.target_user_id ?? undefined,
      content: row.content,
      status: statusOf(row.status),
      handlerId: row.handler_id ?? undefined,
      note: row.note,
      createdAt: new Date(row.created_at),
      handledAt: row.handled_at ? new Date(row.handled_at) : undefined,
    }));
  }

  public async save(ticket: FeedbackTicket): Promise<void> {
    await this.db.query(SAVE_SQL, [
      ticket.code,
      ticket.groupId,
      ticket.userId,
      ticket.kind,
      ticket.targetQq,
      ticket.targetUserId ?? null,
      ticket.content,
      ticket.status,
      ticket.handlerId ?? null,
      ticket.note,
      ticket.createdAt.toISOString(),
      ticket.handledAt?.toISOString() ?? null,
    ]);
  }

  public async remove(code: string): Promise<void> {
    await this.db.query("DELETE FROM feedback_tickets WHERE code = $1", [code]);
  }
}

function kindOf(value: string): FeedbackKind {
  return value === "suggestion" ? "suggestion" : "report";
}

function statusOf(value: string): FeedbackStatus {
  return value === "done" || value === "dismissed" ? value : "pending";
}
