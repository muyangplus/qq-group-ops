/** 报名附加问题：题目写法、答案校验、答题草稿（纯数据，不碰权限与发送）。 */

import {
  CARD_BUTTON_LABEL_MAX,
  CARD_MAX_BUTTONS_PER_ROW,
  CARD_MAX_ROWS,
  CARD_MAX_ROW_TEXT_LENGTH,
  singleLine,
} from "../../bot/cardTemplate.js";

export interface ActivityQuestion {
  label: string;
  /** 选择题的选项；空数组 = 填空题。 */
  options: readonly string[];
  optional: boolean;
}

/** 答案按题目文字对应，不按序号：题目之后被改过，旧答案也不会错位。 */
export interface ActivityAnswer {
  question: string;
  answer: string;
}

export const MAX_QUESTIONS = 5;
export const QUESTION_LABEL_MAX = 20;
export const ANSWER_MAX = 50;

/** 留一行给「跳过」。 */
const MAX_OPTION_ROWS = CARD_MAX_ROWS - 1;
const OPTIONAL_SUFFIX = /\s*[（(]选填[）)]\s*$/u;

/**
 * 解析 `组别=A组/B组；尺码=S/M/L；备注（选填）`。
 *
 * 题与题用分号分开；带 `=` 的是选择题，选项用 `/` 分开；不带的是填空题。
 */
export function parseQuestions(
  value: string,
  max: number = MAX_QUESTIONS,
): ActivityQuestion[] {
  const questions = value
    .split(/[；;\n]/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map(parseQuestion);
  if (questions.length === 0) {
    throw new Error("请至少填写一道题，例如：组别=A组/B组；尺码=S/M/L；备注（选填）");
  }
  if (questions.length > max) {
    throw new Error(`最多 ${max} 道题（收到 ${questions.length} 道）`);
  }
  if (new Set(questions.map((question) => question.label)).size < questions.length) {
    throw new Error("题目不能重复");
  }
  return questions;
}

function parseQuestion(raw: string): ActivityQuestion {
  const optional = OPTIONAL_SUFFIX.test(raw) || /[（(]选填[）)]\s*[=＝]/u.test(raw);
  const [head = "", ...tail] = raw.replace(OPTIONAL_SUFFIX, "").split(/[=＝]/u);
  const label = singleLine(head.replace(OPTIONAL_SUFFIX, ""));
  if (label.length === 0) {
    throw new Error(`题目不能为空（收到：${raw}）`);
  }
  if (label.length > QUESTION_LABEL_MAX) {
    throw new Error(`题目最多 ${QUESTION_LABEL_MAX} 个字（收到：${label}）`);
  }
  if (tail.length === 0) {
    return { label, options: [], optional };
  }
  const options = tail
    .join("=")
    .split("/")
    .map(singleLine)
    .filter((option) => option.length > 0);
  if (options.length < 2) {
    throw new Error(`「${label}」至少需要两个选项，用 / 分隔（填空题不使用 =）`);
  }
  if (new Set(options).size < options.length) {
    throw new Error(`「${label}」的选项不能重复`);
  }
  const tooLong = options.find((option) => option.length > CARD_BUTTON_LABEL_MAX);
  if (tooLong !== undefined) {
    throw new Error(`选项最多 ${CARD_BUTTON_LABEL_MAX} 个字（收到：${tooLong}）`);
  }
  if (packOptions(options).length > MAX_OPTION_ROWS) {
    throw new Error(`「${label}」的选项过多，超出按钮显示范围，请减少选项或缩短文字`);
  }
  return { label, options, optional };
}

/** 题目还原成 `parseQuestions` 能读的写法（配置卡、后台编辑框、审计）。 */
export function formatQuestions(questions: readonly ActivityQuestion[]): string {
  return questions
    .map(
      ({ label, options, optional }) =>
        label +
        (options.length > 0 ? `=${options.join("/")}` : "") +
        (optional ? "（选填）" : ""),
    )
    .join("；");
}

/** 选项排成按钮行（返回下标）：每行总字数和个数都不超过卡片标准。 */
export function packOptions(options: readonly string[]): number[][] {
  const rows: number[][] = [];
  let width = 0;
  for (const [index, option] of options.entries()) {
    const row = rows.at(-1);
    if (
      row === undefined ||
      row.length >= CARD_MAX_BUTTONS_PER_ROW ||
      width + option.length > CARD_MAX_ROW_TEXT_LENGTH
    ) {
      rows.push([index]);
      width = option.length;
    } else {
      row.push(index);
      width += option.length;
    }
  }
  return rows;
}

/** 校验一道题的答案并归一；空串 = 跳过（只有选填题可以）。不合格时抛错。 */
export function checkAnswer(question: ActivityQuestion, raw: string): string {
  const answer = singleLine(raw);
  if (answer.length === 0) {
    if (question.optional) {
      return "";
    }
    throw new Error(`「${question.label}」必须填写`);
  }
  if (question.options.length > 0) {
    const matched = question.options.find(
      (option) => option.toLowerCase() === answer.toLowerCase(),
    );
    if (matched === undefined) {
      throw new Error(
        `「${question.label}」仅可选：${question.options.join("、")}（收到：${answer.slice(0, ANSWER_MAX)}）`,
      );
    }
    return matched;
  }
  if (answer.length > ANSWER_MAX) {
    throw new Error(
      `「${question.label}」最多 ${ANSWER_MAX} 个字（收到 ${answer.length} 个）`,
    );
  }
  return answer;
}

/** 题目的短指纹：放进按钮里，题目改过之后旧按钮不会把答案记到别的选项上。 */
export function questionsVersion(questions: readonly ActivityQuestion[]): string {
  let hash = 0;
  for (const char of formatQuestions(questions)) {
    hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0;
  }
  return hash.toString(36);
}

export function parseStoredQuestions(raw: string): ActivityQuestion[] {
  return parseJsonArray(raw).flatMap((item) =>
    typeof item.label === "string" && item.label.length > 0
      ? [
          {
            label: item.label,
            options: Array.isArray(item.options)
              ? item.options.filter((option) => typeof option === "string")
              : [],
            optional: item.optional === true,
          },
        ]
      : [],
  );
}

export function parseStoredAnswers(raw: string): ActivityAnswer[] {
  return parseJsonArray(raw).flatMap((item) =>
    typeof item.question === "string" && typeof item.answer === "string"
      ? [{ question: item.question, answer: item.answer }]
      : [],
  );
}

function parseJsonArray(raw: string): Record<string, unknown>[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item) => typeof item === "object" && item !== null)
      : [];
  } catch {
    return [];
  }
}

/** 收集到的答案；`missing` 是下一道还没答的题（下标），有它就还不能提交。 */
export interface CollectedAnswers {
  answers: ActivityAnswer[];
  missing: number | undefined;
}

/**
 * 合并「这次写在指令里的答案」与之前答过的草稿。
 *
 * `inline` 是按题目顺序写的答案，用 `|` 隔开，可以只写前几题；
 * 有一个不合格就抛错，前面合格的已经记下。
 */
export function collectDraftAnswers(
  drafts: SignupDrafts,
  formId: string,
  userId: string,
  questions: readonly ActivityQuestion[],
  inline = "",
): CollectedAnswers {
  if (inline.trim().length > 0) {
    const parts = inline.split(/[|｜]/u);
    if (parts.length > questions.length) {
      throw new Error(`共 ${questions.length} 道题，收到 ${parts.length} 个答案`);
    }
    for (const [index, part] of parts.entries()) {
      const question = questions[index]!;
      drafts.set(formId, userId, question.label, checkAnswer(question, part));
    }
  }
  const draft = drafts.get(formId, userId);
  // 答题期间题目可能改过：草稿里的旧答案要能通过现在这道题的校验才算数
  const accepted = questions.map((question) => {
    const answer = draft.get(question.label);
    if (answer === undefined) {
      return undefined;
    }
    try {
      return checkAnswer(question, answer);
    } catch {
      return undefined;
    }
  });
  const missing = accepted.indexOf(undefined);
  return {
    answers: questions.flatMap(({ label }, index) => {
      const answer = accepted[index];
      return answer === undefined ? [] : [{ question: label, answer }];
    }),
    missing: missing < 0 ? undefined : missing,
  };
}

const DRAFT_TTL_MS = 30 * 60 * 1_000;

/**
 * 还没交的答案，只在内存里：没报上名就不该留下个人信息。
 *
 * 30 分钟不动就丢，重启也会丢，重新点「我要报名」即可。
 */
export class SignupDrafts {
  private readonly drafts = new Map<string, { answers: Map<string, string>; at: number }>();

  public constructor(private readonly now: () => number = Date.now) {}

  public get(activityId: string, userId: string): ReadonlyMap<string, string> {
    this.sweep();
    return this.drafts.get(draftKey(activityId, userId))?.answers ?? new Map();
  }

  public set(activityId: string, userId: string, question: string, answer: string): void {
    const answers = new Map(this.get(activityId, userId));
    answers.set(question, answer);
    this.drafts.set(draftKey(activityId, userId), { answers, at: this.now() });
  }

  public delete(activityId: string, userId: string): void {
    this.drafts.delete(draftKey(activityId, userId));
  }

  public clear(): void {
    this.drafts.clear();
  }

  private sweep(): void {
    const cutoff = this.now() - DRAFT_TTL_MS;
    for (const [key, draft] of this.drafts) {
      if (draft.at < cutoff) {
        this.drafts.delete(key);
      }
    }
  }
}

function draftKey(activityId: string, userId: string): string {
  return `${activityId}\u0000${userId}`;
}
