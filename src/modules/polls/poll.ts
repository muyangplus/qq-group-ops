/** 群投票的数据模型、输入校验与计票（纯函数）。 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const POLL_TITLE_MAX = 60;
export const POLL_OPTION_MAX = 30;
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 8;
/** 没写截止时间时开放多久。 */
export const POLL_DEFAULT_DURATION_MS = DAY_MS;
const POLL_MIN_DURATION_MS = 5 * MINUTE_MS;
const POLL_MAX_DURATION_MS = 30 * DAY_MS;

export interface Poll {
  /** 短码（不含 `#`），全局唯一。 */
  readonly code: string;
  readonly groupId: string;
  readonly title: string;
  readonly options: readonly string[];
  readonly createdBy: string;
  readonly createdAt: Date;
  /** 到这个时间自动结束。 */
  readonly endsAt: Date;
  /** 实际结束时间；没有就是还没结束。 */
  readonly endedAt?: Date | undefined;
}

export interface PollVote {
  readonly pollCode: string;
  readonly userId: string;
  /** 选项下标，从 0 开始。 */
  readonly option: number;
  readonly votedAt: Date;
}

export interface PollDraft {
  readonly title: string;
  readonly options: readonly string[];
  readonly durationMs: number;
}

export type PollDraftResult =
  | { ok: true; draft: PollDraft }
  | { ok: false; error: string };

/** 解析 `题目 | 选项 | 选项 | 截止 2小时`；截止可省略，只认最后一段。 */
export function parsePollDraft(text: string): PollDraftResult {
  const segments = text.split(/[|｜]/u).map((segment) => segment.trim());
  const deadline = /^截止\s*[:：]?\s*(.*)$/u.exec(segments.at(-1) ?? "");
  let durationMs = POLL_DEFAULT_DURATION_MS;
  if (deadline) {
    segments.pop();
    const parsed = parseDurationMs(deadline[1] ?? "");
    if (parsed === undefined) {
      return fail("截止格式为距当前的时长，例如「截止 30分钟」「截止 2小时」「截止 3天」。");
    }
    if (parsed < POLL_MIN_DURATION_MS || parsed > POLL_MAX_DURATION_MS) {
      return fail("截止时间必须在 5 分钟到 30 天之间。");
    }
    durationMs = parsed;
  }
  const [title = "", ...rest] = segments;
  const options = rest.filter((option) => option.length > 0);
  const error = draftError(title, options);
  return error === undefined
    ? { ok: true, draft: { title, options, durationMs } }
    : fail(error);
}

function draftError(
  title: string,
  options: readonly string[],
): string | undefined {
  if (title.length === 0) {
    return "请填写投票题目。";
  }
  if (title.length > POLL_TITLE_MAX) {
    return `题目最多 ${POLL_TITLE_MAX} 个字（当前 ${title.length} 个）。`;
  }
  if (options.length < POLL_MIN_OPTIONS || options.length > POLL_MAX_OPTIONS) {
    return `选项数量必须为 ${POLL_MIN_OPTIONS}–${POLL_MAX_OPTIONS} 个（当前 ${options.length} 个），用 | 分隔。`;
  }
  const long = options.find((option) => option.length > POLL_OPTION_MAX);
  if (long !== undefined) {
    return `每个选项最多 ${POLL_OPTION_MAX} 个字，「${long.slice(0, 10)}…」超出长度。`;
  }
  return new Set(options).size < options.length ? "有重复的选项。" : undefined;
}

const UNIT_MS: Readonly<Record<string, number>> = {
  分: MINUTE_MS,
  分钟: MINUTE_MS,
  m: MINUTE_MS,
  小时: HOUR_MS,
  h: HOUR_MS,
  天: DAY_MS,
  d: DAY_MS,
};

/** 「30分钟」「2小时」「3天」；看不懂返回 `undefined`。 */
export function parseDurationMs(text: string): number | undefined {
  const match = /^(\d{1,5})\s*(分钟|分|小时|天|[mhd])后?$/iu.exec(text.trim());
  const unit = UNIT_MS[match?.[2]?.toLowerCase() ?? ""];
  return unit === undefined ? undefined : Number(match![1]) * unit;
}

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

export interface PollTally {
  readonly total: number;
  /** 与选项一一对应的票数。 */
  readonly counts: readonly number[];
  /** 得票最多的选项下标；没人投时为空，并列时有多个。 */
  readonly leaders: readonly number[];
}

export function tallyPoll(poll: Poll, votes: Iterable<PollVote>): PollTally {
  const counts = poll.options.map(() => 0);
  let total = 0;
  for (const { option } of votes) {
    if (counts[option] !== undefined) {
      counts[option] += 1;
      total += 1;
    }
  }
  const top = Math.max(...counts);
  return {
    total,
    counts,
    leaders:
      total === 0
        ? []
        : counts.flatMap((count, index) => (count === top ? [index] : [])),
  };
}
