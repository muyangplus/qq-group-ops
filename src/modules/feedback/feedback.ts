/** 举报和意见的数据模型与输入校验（纯函数）。 */

export const FEEDBACK_MIN_LENGTH = 5;
export const FEEDBACK_MAX_LENGTH = 500;
export const FEEDBACK_NOTE_MAX = 200;
/** 每人 24 小时最多提交几条。 */
export const FEEDBACK_DAILY_LIMIT = 5;

/** 举报 / 意见。 */
export type FeedbackKind = "report" | "suggestion";
/** 待处理 / 已处理 / 不处理。 */
export type FeedbackStatus = "pending" | "done" | "dismissed";
export type FeedbackDecision = Exclude<FeedbackStatus, "pending">;

export interface FeedbackTicket {
  /** 短码（不含 `#`），全局唯一。 */
  readonly code: string;
  readonly groupId: string;
  readonly userId: string;
  readonly kind: FeedbackKind;
  /** 被举报人的 QQ 号，由提交人自己填；没填为空串。 */
  readonly targetQq: string;
  /** 提交时这个 QQ 号绑定的人；没绑定过为 `undefined`。 */
  readonly targetUserId?: string | undefined;
  readonly content: string;
  readonly status: FeedbackStatus;
  readonly handlerId?: string | undefined;
  /** 处理备注：只给审核员看。 */
  readonly note: string;
  readonly createdAt: Date;
  readonly handledAt?: Date | undefined;
}

export const FEEDBACK_KIND_LABELS: Readonly<Record<FeedbackKind, string>> = {
  report: "举报",
  suggestion: "意见",
};

export const FEEDBACK_STATUS_LABELS: Readonly<Record<FeedbackStatus, string>> = {
  pending: "待处理",
  done: "已处理",
  dismissed: "不处理",
};

/** @throws 太短或太长时抛中文原因。 */
export function checkContent(kind: FeedbackKind, raw: string): string {
  const content = raw.replace(/\r\n?/gu, "\n").trim();
  if (content.length < FEEDBACK_MIN_LENGTH) {
    throw new Error(
      kind === "report"
        ? `请写清楚发生了什么（至少 ${FEEDBACK_MIN_LENGTH} 个字）。`
        : `意见至少写 ${FEEDBACK_MIN_LENGTH} 个字。`,
    );
  }
  if (content.length > FEEDBACK_MAX_LENGTH) {
    throw new Error(
      `最多写 ${FEEDBACK_MAX_LENGTH} 个字（现在 ${content.length} 个）。`,
    );
  }
  return content;
}

export function isQqNumber(value: string | undefined): value is string {
  return /^[1-9]\d{4,10}$/u.test(value ?? "");
}
