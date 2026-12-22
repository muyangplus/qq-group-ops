import { compileKeyword, KeywordText } from "../moderation/keywordMatcher.js";
import type { PrivateFaq } from "./faqRepository.js";

/** 一次最多列几条让提问的人自己选。 */
const MAX_CANDIDATES = 5;

/**
 * 按提问找问答，只比对文字，不用 AI。
 *
 * 1. 整句就是问题本身或某个关键词：直接用这一条；
 * 2. 否则看提问里出现了哪些关键词：关键词最长的那条最具体，优先；
 * 3. 一样长的有好几条：都返回，由提问的人选。
 */
export function matchFaqs(
  faqs: readonly PrivateFaq[],
  message: string,
): PrivateFaq[] {
  const asked = compact(message);
  if (asked.length === 0) {
    return [];
  }
  const exact = faqs.filter((faq) =>
    [faq.question, ...faq.keywords].some((text) => compact(text) === asked),
  );
  if (exact.length > 0) {
    return exact.slice(0, MAX_CANDIDATES);
  }
  const text = new KeywordText(fold(message));
  let longest = 0;
  let hits: PrivateFaq[] = [];
  for (const faq of faqs) {
    const length = Math.max(
      0,
      ...faq.keywords
        .filter((word) => text.find(compileKeyword(fold(word))) === "hit")
        .map((word) => compact(word).length),
    );
    if (length === 0 || length < longest) {
      continue;
    }
    if (length > longest) {
      longest = length;
      hits = [];
    }
    hits.push(faq);
  }
  return hits.slice(0, MAX_CANDIDATES);
}

/** 全角转半角、忽略大小写。 */
function fold(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}

/** 再去掉空白和标点：「怎么报名？」和「怎么报名」算同一句。 */
export function compact(text: string): string {
  return fold(text).replace(/[\s\p{P}]+/gu, "");
}
