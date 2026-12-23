import type { Queryable } from "../../infra/db/queryable.js";
import {
  parseStoredAnswers,
  parseStoredQuestions,
} from "../activity/activitySignupForm.js";
import type { CollectForm, FormSubmission } from "./form.js";

export interface FormRepository {
  findForms(): Promise<CollectForm[]>;
  findSubmissions(): Promise<FormSubmission[]>;
  saveForm(form: CollectForm): Promise<void>;
  /** 每人每张表一行：重填会覆盖。 */
  saveSubmission(submission: FormSubmission): Promise<void>;
  removeSubmission(formCode: string, userId: string): Promise<void>;
  /** 连同填写内容一起删。 */
  removeForm(code: string): Promise<void>;
}

interface FormRow {
  code: string;
  group_id: string;
  title: string;
  intro: string;
  questions: string;
  created_by: string;
  created_at: string | Date;
  ends_at: string | Date;
  closed_at: string | Date | null;
}

interface SubmissionRow {
  form_code: string;
  user_id: string;
  answers: string;
  submitted_at: string | Date;
  updated_at: string | Date;
}

const SELECT_FORMS_SQL = `
SELECT code, group_id, title, intro, questions, created_by, created_at, ends_at, closed_at
FROM collect_forms
ORDER BY created_at ASC, code ASC
`.trim();

const SELECT_SUBMISSIONS_SQL = `
SELECT form_code, user_id, answers, submitted_at, updated_at
FROM collect_form_submissions
ORDER BY submitted_at ASC, user_id ASC
`.trim();

const SAVE_FORM_SQL = `
INSERT INTO collect_forms (
  code, group_id, title, intro, questions, created_by, created_at, ends_at, closed_at
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
ON CONFLICT (code) DO UPDATE SET
  title = EXCLUDED.title,
  intro = EXCLUDED.intro,
  questions = EXCLUDED.questions,
  ends_at = EXCLUDED.ends_at,
  closed_at = EXCLUDED.closed_at
`.trim();

const SAVE_SUBMISSION_SQL = `
INSERT INTO collect_form_submissions (
  form_code, user_id, answers, submitted_at, updated_at
) VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (form_code, user_id) DO UPDATE SET
  answers = EXCLUDED.answers,
  updated_at = EXCLUDED.updated_at
`.trim();

export class SqlFormRepository implements FormRepository {
  public constructor(private readonly db: Queryable) {}

  public async findForms(): Promise<CollectForm[]> {
    const { rows } = await this.db.query<FormRow>(SELECT_FORMS_SQL);
    return rows.map((row) => ({
      code: row.code,
      groupId: row.group_id,
      title: row.title,
      intro: row.intro,
      questions: parseStoredQuestions(row.questions),
      createdBy: row.created_by,
      createdAt: new Date(row.created_at),
      endsAt: new Date(row.ends_at),
      ...(row.closed_at ? { closedAt: new Date(row.closed_at) } : {}),
    }));
  }

  public async findSubmissions(): Promise<FormSubmission[]> {
    const { rows } = await this.db.query<SubmissionRow>(SELECT_SUBMISSIONS_SQL);
    return rows.map((row) => ({
      formCode: row.form_code,
      userId: row.user_id,
      answers: parseStoredAnswers(row.answers),
      submittedAt: new Date(row.submitted_at),
      updatedAt: new Date(row.updated_at),
    }));
  }

  public async saveForm(form: CollectForm): Promise<void> {
    await this.db.query(SAVE_FORM_SQL, [
      form.code,
      form.groupId,
      form.title,
      form.intro,
      JSON.stringify(form.questions),
      form.createdBy,
      form.createdAt.toISOString(),
      form.endsAt.toISOString(),
      form.closedAt?.toISOString() ?? null,
    ]);
  }

  public async saveSubmission(submission: FormSubmission): Promise<void> {
    await this.db.query(SAVE_SUBMISSION_SQL, [
      submission.formCode,
      submission.userId,
      JSON.stringify(submission.answers),
      submission.submittedAt.toISOString(),
      submission.updatedAt.toISOString(),
    ]);
  }

  public async removeSubmission(
    formCode: string,
    userId: string,
  ): Promise<void> {
    await this.db.query(
      "DELETE FROM collect_form_submissions WHERE form_code = $1 AND user_id = $2",
      [formCode, userId],
    );
  }

  public async removeForm(code: string): Promise<void> {
    await this.db.query(
      "DELETE FROM collect_form_submissions WHERE form_code = $1",
      [code],
    );
    await this.db.query("DELETE FROM collect_forms WHERE code = $1", [code]);
  }
}
