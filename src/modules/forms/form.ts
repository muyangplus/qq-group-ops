/** 信息收集表的数据模型与输入校验（纯函数）。 */

import { singleLine } from "../../bot/cardTemplate.js";
import {
  parseQuestions,
  type ActivityAnswer,
  type ActivityQuestion,
} from "../activity/activitySignupForm.js";
import { parseDurationMs } from "../polls/poll.js";

const DAY_MS = 24 * 60 * 60_000;

export const FORM_TITLE_MAX = 40;
export const FORM_INTRO_MAX = 200;
export const FORM_MAX_QUESTIONS = 10;
/** 没写截止时间时收多久。 */
export const FORM_DEFAULT_DURATION_MS = 7 * DAY_MS;
const FORM_MIN_DURATION_MS = 5 * 60_000;
const FORM_MAX_DURATION_MS = 180 * DAY_MS;

/** 这些信息泄露后果严重，机器人不收（`docs/DATA-COMPLIANCE.md`）。 */
const SENSITIVE_LABEL = /身份证|银行卡|信用卡|密码|口令|验证码/u;

export interface CollectForm {
  /** 短码（不含 `#`），全局唯一。 */
  readonly code: string;
  readonly groupId: string;
  readonly title: string;
  /** 说明：收来做什么用；可以为空。 */
  readonly intro: string;
  readonly questions: readonly ActivityQuestion[];
  readonly createdBy: string;
  readonly createdAt: Date;
  /** 到这个时间自动停止收集。 */
  readonly endsAt: Date;
  /** 手动提前停止的时间。 */
  readonly closedAt?: Date | undefined;
}

export interface FormSubmission {
  readonly formCode: string;
  readonly userId: string;
  readonly answers: readonly ActivityAnswer[];
  readonly submittedAt: Date;
  readonly updatedAt: Date;
}

export interface FormInput {
  readonly title: string;
  readonly intro: string;
  /** 写法同报名附加问题：`组别=A组/B组；尺码；备注（选填）`。 */
  readonly questions: string;
  readonly endsAt: Date;
}

export type CheckedForm = Pick<
  CollectForm,
  "title" | "intro" | "questions" | "endsAt"
>;

/** @throws 内容不合规时抛中文原因。 */
export function checkForm(input: FormInput, now: Date): CheckedForm {
  const title = singleLine(input.title);
  if (title.length === 0) {
    throw new Error("请填写标题。");
  }
  if (title.length > FORM_TITLE_MAX) {
    throw new Error(`标题最多 ${FORM_TITLE_MAX} 个字（当前 ${title.length} 个）。`);
  }
  const intro = input.intro.replace(/\r\n?/gu, "\n").trim();
  if (intro.length > FORM_INTRO_MAX) {
    throw new Error(`说明最多 ${FORM_INTRO_MAX} 个字（当前 ${intro.length} 个）。`);
  }
  const questions = parseQuestions(input.questions, FORM_MAX_QUESTIONS);
  const sensitive = questions.find(({ label }) => SENSITIVE_LABEL.test(label));
  if (sensitive) {
    throw new Error(
      `不能收集「${sensitive.label}」：请勿通过机器人收集身份证号、银行卡号、密码等信息。`,
    );
  }
  const duration = input.endsAt.getTime() - now.getTime();
  if (!(duration >= FORM_MIN_DURATION_MS && duration <= FORM_MAX_DURATION_MS)) {
    throw new Error("截止时间必须在 5 分钟到 180 天之间。");
  }
  return { title, intro, questions, endsAt: input.endsAt };
}

/**
 * 解析 `标题 | 题目；题目 | 截止 3天`；截止可省略。
 *
 * @throws 写法不对时抛中文原因。
 */
export function parseFormDraft(text: string, now: Date): FormInput {
  const segments = text.split(/[|｜]/u).map((segment) => segment.trim());
  const deadline = /^截止\s*[:：]?\s*(.*)$/u.exec(segments.at(-1) ?? "");
  let durationMs = FORM_DEFAULT_DURATION_MS;
  if (deadline) {
    segments.pop();
    const parsed = parseDurationMs(deadline[1] ?? "");
    if (parsed === undefined) {
      throw new Error("截止格式为距当前的时长，例如「截止 2小时」「截止 3天」。");
    }
    durationMs = parsed;
  }
  const [title = "", questions = "", ...rest] = segments;
  if (rest.length > 0) {
    throw new Error("题目之间请用分号分隔，不使用 |。");
  }
  return {
    title,
    intro: "",
    questions,
    endsAt: new Date(now.getTime() + durationMs),
  };
}
