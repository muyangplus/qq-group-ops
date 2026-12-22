/**
 * 关键词匹配（ADR-0082）：找到关键词之后，再排除「只是碰巧包含这几个字」的情况。
 *
 * 只看关键词所在的上下文，不改关键词本身。结果分三种：命中、没命中、疑似
 * （汉字词前后两头都切在别的词中间，可能是误判也可能是真的，交给人看）。
 */

/** 这个长度以内的纯字母词按整词匹配：更长的词很少碰巧出现在别的词里。 */
const WHOLE_WORD_MAX_LETTERS = 4;
/** 这个长度以内的纯数字按整串匹配；更长的多半是号码，前面可能带区号。 */
const WHOLE_NUMBER_MAX_DIGITS = 6;
/** 这个长度以内的汉字词检查是否跨在两个词中间。 */
const SPLIT_CHECK_MAX_HAN = 3;

/** @ 与表情标记：里面的 openid 和 base64 是乱码，不是成员写的字。 */
export const MARKUP = /<@!?[\w-]+>|<faceType=[^<>]*>/giu;
/** 链接：带协议，或者是带路径的域名。 */
const URL = /https?:\/\/[\x21-\x7e]+|(?:[a-z0-9-]+\.)+[a-z]{2,}\/[\x21-\x7e]*/giu;

/** 「加微」「加威」这类简写的后半截：分词把它们当成一个词时，仍然算命中。 */
const CONTACT_WORDS: ReadonlySet<string> = new Set(["微信", "威信", "薇信"]);

const segmenter = new Intl.Segmenter("zh", { granularity: "word" });

export type KeywordHit = "hit" | "suspect" | "none";

export interface Keyword {
  readonly text: string;
  readonly kind: "letters" | "digits" | "han" | "other";
  /** 关键词本身就在写标记（如 `<@`）：要对着原文找。 */
  readonly raw: boolean;
}

export function compileKeyword(text: string): Keyword {
  return { text, kind: kindOf(text), raw: /<|facetype|faceid/iu.test(text) };
}

function kindOf(text: string): Keyword["kind"] {
  if (/^[a-z]+$/iu.test(text) && text.length <= WHOLE_WORD_MAX_LETTERS) {
    return "letters";
  }
  if (/^\d+$/u.test(text) && text.length <= WHOLE_NUMBER_MAX_DIGITS) {
    return "digits";
  }
  return /^\p{Script=Han}+$/u.test(text) &&
    text.length > 1 &&
    text.length <= SPLIT_CHECK_MAX_HAN
    ? "han"
    : "other";
}

interface Span {
  readonly start: number;
  readonly end: number;
}

/** 一条消息；链接与分词只在真的找到关键词时才算，同一条消息只算一次。 */
export class KeywordText {
  private readonly text: string;
  private links: readonly Span[] | undefined;
  private words: readonly Span[] | undefined;

  public constructor(private readonly original: string) {
    this.text = original.includes("<") ? original.replace(MARKUP, " ") : original;
  }

  /** @param exceptions 例外词：关键词落在这些词里面时不算。 */
  public find(keyword: Keyword, exceptions: readonly string[] = []): KeywordHit {
    if (keyword.raw) {
      return this.original.includes(keyword.text) ? "hit" : "none";
    }
    const { text } = this;
    const { length } = keyword.text;
    let result: KeywordHit = "none";
    let start = text.indexOf(keyword.text);
    while (start >= 0) {
      const span = { start, end: start + length };
      if (
        this.isRealHit(keyword, span) &&
        !exceptions.some((phrase) => isInside(text, span, phrase))
      ) {
        if (keyword.kind !== "han" || !this.isSplit(span)) {
          return "hit";
        }
        result = "suspect";
      }
      start = text.indexOf(keyword.text, start + 1);
    }
    return result;
  }

  private isRealHit({ text: word, kind }: Keyword, span: Span): boolean {
    switch (kind) {
      case "letters":
        return this.isWholeWord(word, span);
      case "digits":
        return this.isWholeRun(word, span, /\d/u);
      case "han":
      case "other":
        return true;
    }
  }

  private isWholeWord(word: string, span: Span): boolean {
    const { text } = this;
    if (this.isInLink(span)) {
      // 链接里的随机编号字母数字混排，两边都要断开才算
      return (
        !/[a-z0-9]/iu.test(text.charAt(span.start - 1)) &&
        /^s?(?![a-z0-9])/iu.test(text.slice(span.end, span.end + 2))
      );
    }
    if (this.isWholeRun(word, span, /[a-z]/iu)) {
      return true;
    }
    if (/[a-z]/iu.test(text.charAt(span.start - 1))) {
      return false;
    }
    // 复数（ads）、带协议名（https），以及后面直接跟着账号（vxabc123）
    const rest = /^[a-z0-9]*/iu.exec(text.slice(span.end))?.[0] ?? "";
    return /^s(?![a-z])/iu.test(rest) || /\d/u.test(rest);
  }

  /** 两边没有同类字符，或者整串就是这个词在重复（sbsb、66666）。 */
  private isWholeRun(word: string, { start, end }: Span, same: RegExp): boolean {
    const { text } = this;
    let from = start;
    let to = end;
    while (from > 0 && same.test(text.charAt(from - 1))) {
      from -= 1;
    }
    while (to < text.length && same.test(text.charAt(to))) {
      to += 1;
    }
    if (from === start && to === end) {
      return true;
    }
    const run = text.slice(from, to);
    return word.repeat(Math.ceil(run.length / word.length)).startsWith(run);
  }

  private isInLink(span: Span): boolean {
    this.links ??= [...this.text.matchAll(URL)].map((match) => ({
      start: match.index,
      end: match.index + match[0].length,
    }));
    return this.links.some(
      (link) => link.start <= span.start && span.end <= link.end,
    );
  }

  /** 前后两头都切在别的词中间：「近代|考古」里的「代考」、「代办|证书」里的「办证」。 */
  private isSplit({ start, end }: Span): boolean {
    this.words ??= [...segmenter.segment(this.text)].map((word) => ({
      start: word.index,
      end: word.index + word.segment.length,
    }));
    const head = this.words.find((word) => word.start < start && start < word.end);
    const tail = this.words.find((word) => word.start < end && end < word.end);
    return (
      head !== undefined &&
      tail !== undefined &&
      head !== tail &&
      !CONTACT_WORDS.has(this.text.slice(tail.start, tail.end))
    );
  }
}

/** 这一处关键词是不是整个落在 `phrase` 里面。 */
function isInside(text: string, { start, end }: Span, phrase: string): boolean {
  const at = text.indexOf(phrase, Math.max(0, end - phrase.length));
  return at >= 0 && at <= start;
}
