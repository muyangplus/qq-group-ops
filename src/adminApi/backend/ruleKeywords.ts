import { RULE_KEYWORD_MAX_LENGTH } from "../../modules/rules/ruleFormat.js";

/** 被跳过的词与原因 —— **不静默**，界面要如实显示。 */
export interface SkippedKeyword {
  word: string;
  reason: string;
}

export interface KeywordPlan {
  /** 真正要加 / 要删的词（已去空白）。 */
  changed: string[];
  skipped: SkippedKeyword[];
}

/** 加词：逐词按指令层 `/rules add keyword` 的同一套规则校验（空 / 超长 / 重复）。 */
export function planKeywordAdditions(
  words: readonly string[],
  current: readonly string[],
): KeywordPlan {
  return planKeywords(words, (word, changed) => {
    if (word.length > RULE_KEYWORD_MAX_LENGTH) {
      return `超过 ${RULE_KEYWORD_MAX_LENGTH} 字`;
    }
    return current.includes(word) || changed.includes(word)
      ? "已存在"
      : undefined;
  });
}

/** 删词：与指令层一致，删不存在的词要明确报「不存在」。 */
export function planKeywordRemovals(
  words: readonly string[],
  current: readonly string[],
): KeywordPlan {
  return planKeywords(words, (word) =>
    current.includes(word) ? undefined : "不存在",
  );
}

/** @param reject 返回跳过原因；`undefined` = 接受这个词。 */
function planKeywords(
  words: readonly string[],
  reject: (word: string, changed: readonly string[]) => string | undefined,
): KeywordPlan {
  const plan: KeywordPlan = { changed: [], skipped: [] };
  for (const raw of words) {
    const word = raw.trim();
    if (word.length === 0) {
      plan.skipped.push({ word: raw, reason: "空词" });
      continue;
    }
    const reason = reject(word, plan.changed);
    if (reason === undefined) {
      plan.changed.push(word);
    } else {
      plan.skipped.push({ word, reason });
    }
  }
  return plan;
}

/** 关键词批量增删的人话摘要：说清「加了几个、跳过几个以及为什么跳过」。 */
export function summarizeKeywordChange(
  verb: string,
  changed: readonly string[],
  skipped: readonly SkippedKeyword[],
  total: number,
): string {
  const parts = [`已${verb} ${changed.length} 个关键词`];
  if (skipped.length > 0) {
    parts.push(
      `跳过 ${skipped.length} 个（${skipped
        .map((item) => `${item.word}：${item.reason}`)
        .join("；")}）`,
    );
  }
  parts.push(`当前共 ${total} 条`);
  return `${parts.join("，")}。`;
}
