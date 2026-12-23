import { formatDisplayTime } from "../../kernel/timeFormat.js";
import { csvEscape, safeCell } from "../activity/activityExport.js";
import type { CollectForm, FormSubmission } from "./form.js";

export interface FormExportInput {
  form: CollectForm;
  submissions: readonly FormSubmission[];
  /** 填写人的展示名（QQ号 / 昵称 / 短码）。 */
  userLabel: (userId: string) => string;
  /** `false` = 脱敏：不带填写人，填空题只写「已填」，选择题照常（统计用）。 */
  full: boolean;
}

/** 收集表导出成 CSV；时间按展示时区。 */
export function buildFormCsv(input: FormExportInput): string {
  const { form, submissions, userLabel, full } = input;
  const columns = answerColumns(form, submissions);
  // 题目改过之后，不在现有题目里的旧答案一律按填空题对待
  const choices = new Set(
    form.questions
      .filter(({ options }) => options.length > 0)
      .map(({ label }) => label),
  );
  const rows = submissions.map((submission, index) => [
    String(index + 1),
    ...(full ? [safeCell(userLabel(submission.userId))] : []),
    formatDisplayTime(submission.updatedAt),
    ...columns.map((column) => {
      const answer =
        submission.answers.find(({ question }) => question === column)?.answer ??
        "";
      return full || choices.has(column) || answer === ""
        ? safeCell(answer)
        : "已填";
    }),
  ]);
  return [
    ["序号", ...(full ? ["填写人"] : []), "填写时间", ...columns.map(safeCell)],
    ...rows,
  ]
    .map((row) => row.map(csvEscape).join(","))
    .join("\n")
    .concat("\n");
}

/** 现在的题目在前；题目改过时，旧答案对应的题也留一列，不丢数据。 */
export function answerColumns(
  form: CollectForm,
  submissions: readonly FormSubmission[],
): string[] {
  return [
    ...new Set([
      ...form.questions.map(({ label }) => label),
      ...submissions.flatMap(({ answers }) =>
        answers.map(({ question }) => question),
      ),
    ]),
  ];
}
