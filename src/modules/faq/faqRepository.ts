import type { Queryable } from "../../infra/db/queryable.js";

/** 一条私信常见问答；所有群共用一份（私信里没有「哪个群」）。 */
export interface PrivateFaq {
  id: string;
  question: string;
  /** 提问里出现其中任何一个就算问到这一条。 */
  keywords: string[];
  answer: string;
  enabled: boolean;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

export interface PrivateFaqRepository {
  findAll(): Promise<PrivateFaq[]>;
  save(faq: PrivateFaq): Promise<void>;
  remove(id: string): Promise<void>;
}

interface PrivateFaqRow {
  faq_id: string;
  question: string;
  keywords: string;
  answer: string;
  enabled: boolean | number;
  created_at: string | Date;
  updated_by: string;
  updated_at: string | Date;
}

const SELECT_ALL_SQL = `
SELECT faq_id, question, keywords, answer, enabled, created_at, updated_by, updated_at
FROM private_faqs
ORDER BY created_at ASC, faq_id ASC
`.trim();

const UPSERT_SQL = `
INSERT INTO private_faqs (
  faq_id, question, keywords, answer, enabled, created_at, updated_by, updated_at
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
ON CONFLICT (faq_id) DO UPDATE SET
  question = EXCLUDED.question,
  keywords = EXCLUDED.keywords,
  answer = EXCLUDED.answer,
  enabled = EXCLUDED.enabled,
  updated_by = EXCLUDED.updated_by,
  updated_at = EXCLUDED.updated_at
`.trim();

const DELETE_SQL = "DELETE FROM private_faqs WHERE faq_id = $1";

export class SqlPrivateFaqRepository implements PrivateFaqRepository {
  public constructor(private readonly db: Queryable) {}

  public async findAll(): Promise<PrivateFaq[]> {
    const result = await this.db.query<PrivateFaqRow>(SELECT_ALL_SQL);
    return result.rows.map((row) => ({
      id: row.faq_id,
      question: row.question,
      keywords: parseKeywords(row.keywords),
      answer: row.answer,
      // SQLite 没有布尔类型，读回来是 0/1
      enabled: Boolean(row.enabled),
      createdAt: toIso(row.created_at),
      updatedBy: row.updated_by,
      updatedAt: toIso(row.updated_at),
    }));
  }

  public async save(faq: PrivateFaq): Promise<void> {
    await this.db.query(UPSERT_SQL, [
      faq.id,
      faq.question,
      JSON.stringify(faq.keywords),
      faq.answer,
      faq.enabled,
      faq.createdAt,
      faq.updatedBy,
      faq.updatedAt,
    ]);
  }

  public async remove(id: string): Promise<void> {
    await this.db.query(DELETE_SQL, [id]);
  }
}

/** 关键词存成 JSON 数组；读不出来时按「没有关键词」处理，问题本身仍然能匹配。 */
function parseKeywords(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function toIso(value: string | Date): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}
