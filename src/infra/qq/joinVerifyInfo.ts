/** 官方入群申请的 `verify_info`：事件推送与申请列表共用同一结构。 */

export interface JoinVerifyInfo {
  method?: string | undefined;
  /** 申请人的回答；被邀请入群等没有验证信息时为空。 */
  answer?: string | undefined;
  /** 管理员问答的题目，仅用于展示。 */
  questions: string[];
}

/**
 * 解析 `verify_info`。
 *
 * 入群验证有两种方式，答案字段不一样：
 * - `method = verify_message`：答案在 `verify_message`；
 * - `method = admin_review_qa`：答案在 `review_qa_list[].answer`。
 */
export function parseJoinVerifyInfo(value: unknown): JoinVerifyInfo {
  if (!isRecord(value)) {
    return { questions: [] };
  }
  const questions: string[] = [];
  const answers: string[] = [];
  const qaList = Array.isArray(value.review_qa_list)
    ? value.review_qa_list
    : [];
  for (const item of qaList) {
    if (!isRecord(item)) {
      continue;
    }
    const question = text(item.question);
    const answer = text(item.answer);
    if (question !== undefined) {
      questions.push(question);
    }
    if (answer !== undefined) {
      answers.push(answer);
    }
  }
  return {
    method: text(value.method),
    answer:
      text(value.verify_message) ??
      (answers.length > 0 ? answers.join("  ") : undefined),
    questions,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
