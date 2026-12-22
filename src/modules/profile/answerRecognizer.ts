import type { ClassInfo, MemberRoster } from "./memberRoster.js";
import { recognizeName } from "./nameRecognizer.js";

/**
 * 从入群回答里识别班级与姓名。
 *
 * 申请人的写法五花八门（`22级材化11班`、`材料化学2211`、`软工2301`、`材化-2211`），
 * 这里都对照班级索引归到规范名；**对不上唯一一个班级时不猜**，标成 `uncertain` 交给人工。
 */

/**
 * - `exact`：写的就是这个班（规范名，或专业全称 / 年级班号换了顺序）；
 * - `inferred`：按简称推断，且全库只有这一个班对得上；
 * - `uncertain`：像是在写某个班，但有多个可能、班号对不上或有错字；
 * - `none`：没有写班级。
 */
export type ClassCertainty = "exact" | "inferred" | "uncertain" | "none";

/** 没识别到班级时看到了什么，用来告诉申请人该补什么。 */
export type ClassHint = "not_found" | "major_only";

export interface RecognizedAnswer {
  className?: string | undefined;
  info?: ClassInfo | undefined;
  certainty: ClassCertainty;
  /** 申请人的原写法（按简称推断或拿不准时给审核员看）。 */
  written?: string | undefined;
  hint?: ClassHint | undefined;
  name?: string | undefined;
  /** 有内容像姓名但认不准（外文名、很长的一段字）。 */
  nameUncertain: boolean;
}

interface ClassEntry {
  className: string;
  /** 去掉分隔符后的规范名。 */
  key: string;
  /** 班号前的文字与专业全称：写其中任何一个都算写对。 */
  names: string[];
  /** 班号原文（`2211`）；规范名里没有班号时为空。 */
  serial: string;
  /** 两位年级与班号数值，用来对「22级…11班」。 */
  year: string;
  number: number;
  /** 班号后面还有字（`2201A`）：只有写全了才算。 */
  hasSuffix: boolean;
}

interface Span {
  start: number;
  end: number;
}

/** 回答里一处「文字 + 年级班号」的写法。 */
interface Mention extends Span {
  words: string;
  /** `words` 在紧凑文本里的起点。 */
  wordsStart: number;
  serial?: string;
  year: string;
  number: number;
}

interface Compact {
  text: string;
  /** 紧凑文本下标 → 原文下标。 */
  source: number[];
  /** 该字符前面原本有分隔符（或就是开头）。 */
  boundary: boolean[];
}

const entriesCache = new WeakMap<MemberRoster, ClassEntry[]>();

export function recognizeAnswer(
  roster: MemberRoster,
  answer: string,
): RecognizedAnswer {
  const text = normalize(answer);
  const compact = compactOf(text);
  const found = recognizeClass(roster, compact);

  let rest = text;
  for (const { start, end } of found.spans) {
    const from = compact.source[start]!;
    const to = compact.source[end - 1]! + 1;
    rest = rest.slice(0, from) + " ".repeat(to - from) + rest.slice(to);
  }
  const { name, uncertain } = recognizeName(rest, [
    ...roster.listMajors(),
    ...roster.listColleges(),
  ]);
  return {
    ...(found.className !== undefined
      ? { className: found.className, info: roster.infoFor(found.className) }
      : {}),
    certainty: found.certainty,
    ...(found.written !== undefined ? { written: found.written } : {}),
    ...(found.hint !== undefined ? { hint: found.hint } : {}),
    ...(name !== undefined ? { name } : {}),
    // 班级都没写时不必猜剩下的字是不是姓名
    nameUncertain: uncertain && found.certainty !== "none",
  };
}

interface ClassResult {
  className?: string;
  certainty: ClassCertainty;
  written?: string;
  hint?: ClassHint;
  spans: Span[];
}

function recognizeClass(roster: MemberRoster, compact: Compact): ClassResult {
  const entries = entriesOf(roster);
  const resolved = findMentions(compact).map((found) => {
    const resolution = resolveMention(found, compact, entries);
    return { ...resolution, mention: trimLeading(found, resolution, compact) };
  });
  const mentions = resolved.map(({ mention }) => mention);
  const exact = findExact(compact, entries).filter(
    // 「应用化学2211」里的「化学2211」不算：外面那个更长的写法才是申请人要写的
    (hit) =>
      !resolved.some(
        ({ mention, certainty, entry }) =>
          certainty === "exact" &&
          entry?.className !== hit.entry.className &&
          mention.start <= hit.start &&
          mention.end >= hit.end &&
          mention.end - mention.start > hit.end - hit.start,
      ),
  );

  const spans: Span[] = [...exact, ...mentions];
  const writtenOf = (span: Span): string =>
    compact.text.slice(span.start, span.end);

  const certain = new Map<string, { certainty: ClassCertainty; span: Span }>();
  for (const hit of exact) {
    certain.set(hit.entry.className, { certainty: "exact", span: hit });
  }
  for (const { mention, certainty, entry } of resolved) {
    if (!entry || certainty === "uncertain" || certain.has(entry.className)) {
      continue;
    }
    // 已经有规范名时，同一处文字不再按简称另猜一个
    if (exact.some((hit) => overlaps(hit, mention))) {
      continue;
    }
    certain.set(entry.className, { certainty, span: mention });
  }

  if (certain.size === 1) {
    const [className, { certainty, span }] = [...certain][0]!;
    // 班号后面紧跟着多余的数字（「材化22111」）：不知道是哪个班
    if (!strayDigits(compact, span.end)) {
      return {
        className,
        certainty,
        spans,
        ...(certainty === "inferred" ? { written: writtenOf(span) } : {}),
      };
    }
    return { certainty: "uncertain", written: writtenOf(span), spans };
  }
  if (certain.size > 1) {
    return {
      certainty: "uncertain",
      written: [...certain.values()].map(({ span }) => writtenOf(span)).join("、"),
      spans,
    };
  }
  const doubtful = resolved.find(({ certainty }) => certainty === "uncertain");
  if (doubtful) {
    return {
      certainty: "uncertain",
      written: writtenOf(doubtful.mention),
      spans,
    };
  }

  const partial = findIncomplete(compact, entries);
  if (partial) {
    return {
      certainty: "uncertain",
      written: writtenOf(partial),
      spans: [...spans, partial],
    };
  }
  if (mentions.length > 0) {
    return { certainty: "none", hint: "not_found", spans };
  }
  const majorOnly = [...roster.listMajors(), ...roster.listColleges()].some(
    (word) => compact.text.includes(compactOf(normalize(word)).text),
  );
  return {
    certainty: "none",
    ...(majorOnly ? { hint: "major_only" as const } : {}),
    spans,
  };
}

/** 规范名原样出现（忽略空白与标点）；长名优先，重叠的只算一次。 */
function findExact(
  { text }: Compact,
  entries: readonly ClassEntry[],
): Array<Span & { entry: ClassEntry }> {
  const hits: Array<Span & { entry: ClassEntry }> = [];
  for (const entry of entries) {
    for (
      let start = text.indexOf(entry.key);
      start >= 0;
      start = text.indexOf(entry.key, start + 1)
    ) {
      const hit = { start, end: start + entry.key.length, entry };
      if (!hits.some((other) => overlaps(other, hit))) {
        hits.push(hit);
      }
    }
  }
  return hits;
}

const YEAR_FIRST =
  /(?<!\p{N})(?:20)?(\d{2})级?([^\p{N}级]{1,16}?)(?:专业)?第?(\d{1,2})班?(?!\p{N})/gu;
const YEAR_MIDDLE =
  /([^\p{N}]{1,16}?)(?:专业)?(?:20)?(\d{2})级第?(\d{1,2})班?(?!\p{N})/gu;
const SERIAL_LAST = /([^\p{N}]{1,16})(\p{N}+)/gu;

function findMentions(compact: Compact): Mention[] {
  const { text } = compact;
  const mentions: Mention[] = [];
  const add = (mention: Mention): void => {
    if (!mentions.some((other) => overlaps(other, mention))) {
      mentions.push(mention);
    }
  };
  for (const match of text.matchAll(YEAR_FIRST)) {
    const wordsStart = match.index + match[0].indexOf(match[2]!);
    add({
      start: match.index,
      end: match.index + match[0].length,
      words: match[2]!,
      wordsStart,
      year: match[1]!,
      number: Number(match[3]),
    });
  }
  for (const match of text.matchAll(YEAR_MIDDLE)) {
    add({
      start: match.index,
      end: match.index + match[0].length,
      words: match[1]!,
      wordsStart: match.index,
      year: match[2]!,
      number: Number(match[3]),
    });
  }
  for (const match of text.matchAll(SERIAL_LAST)) {
    const digitsStart = match.index + match[1]!.length;
    const serial = leadingSerial(compact, digitsStart, match[2]!);
    if (serial === undefined) {
      continue;
    }
    const short = serial.length === 6 ? serial.slice(2) : serial;
    let end = digitsStart + serial.length;
    if (text[end] === "班") {
      end += 1;
    }
    add({
      start: match.index,
      end,
      words: match[1]!.replace(/专业$/u, ""),
      wordsStart: match.index,
      serial: short,
      year: short.slice(0, 2),
      number: Number(short.slice(2)),
    });
  }
  return mentions;
}

/**
 * 一段数字开头的班号：`2211`、`22 11`、`202211`。
 *
 * 紧凑文本里班号会和后面的学号连在一起，所以按原文的分隔处切开；没有分隔时只认「班号 + 学号」。
 */
function leadingSerial(
  { boundary }: Compact,
  start: number,
  digits: string,
): string | undefined {
  const cuts: number[] = [];
  for (let index = 1; index < digits.length; index += 1) {
    if (boundary[start + index]) {
      cuts.push(index);
    }
  }
  const first = cuts[0] ?? digits.length;
  if (first === 2 && ((cuts[1] ?? digits.length) === 4)) {
    return digits.slice(0, 4);
  }
  if (first >= 3 && first <= 5) {
    return digits.slice(0, first);
  }
  if (first === 6 && digits.startsWith("20")) {
    return digits.slice(0, 6);
  }
  return first >= 12 ? digits.slice(0, 4) : undefined;
}

interface Resolution {
  certainty: ClassCertainty;
  entry?: ClassEntry;
  /** 班级从 `words` 的第几个字开始；前面的字（常常是姓名）不属于班级。 */
  from?: number;
}

/** 去掉班级前面的字，免得把「张三材化2211」里的姓名一起当成班级。 */
function trimLeading(
  mention: Mention,
  { from }: Resolution,
  { boundary }: Compact,
): Mention {
  if (mention.start !== mention.wordsStart) {
    return mention; // 年级写在最前面，文字夹在中间
  }
  let offset = from;
  if (offset === undefined) {
    offset = mention.words.length - 1;
    while (offset > 0 && !boundary[mention.wordsStart + offset]) {
      offset -= 1;
    }
  }
  return { ...mention, start: mention.wordsStart + offset };
}

function resolveMention(
  mention: Mention,
  { boundary }: Compact,
  entries: readonly ClassEntry[],
): Resolution {
  const sameClass = entries.filter((entry) =>
    mention.serial !== undefined
      ? entry.serial === mention.serial
      : entry.year === mention.year && entry.number === mention.number,
  );
  const { words } = mention;
  // 从长到短取结尾的几个字：「我是软工」里真正有用的是「软工」
  for (let from = 0; from < words.length; from += 1) {
    const name = words.slice(from);
    const strong = sameClass.filter((entry) => entry.names.includes(name));
    const hits =
      strong.length > 0
        ? strong
        : sameClass.filter((entry) => isAbbreviation(name, entry));
    if (hits.length === 0) {
      continue;
    }
    const entry = hits[0]!;
    const clean =
      from === 0 ||
      boundary[mention.wordsStart + from] === true ||
      LEAD_IN.test(words.slice(0, from));
    // 「环工2214」对得上「环境类2214」，但库里另有「环工」的班：可能是写错班号
    const otherName =
      strong.length === 0 &&
      entries.some((other) => other.names.includes(name));
    if (hits.length > 1 || !clean || entry.hasSuffix || otherName) {
      return { certainty: "uncertain", from };
    }
    return { certainty: strong.length > 0 ? "exact" : "inferred", entry, from };
  }

  const typo = sameClass.flatMap((entry) => typoOf(words, entry))[0];
  if (typo !== undefined) {
    return { certainty: "uncertain", from: words.length - typo.length };
  }
  // 写得像班级、年级也在库里，只是对不上：可能写错、简称太偏，也可能索引不全，不能当成没写
  const knownYear = entries.some((entry) => entry.year === mention.year);
  const known = entries
    .flatMap((entry) => entry.names)
    .find((name) => words.endsWith(name));
  return {
    certainty: knownYear && words.length >= 2 ? "uncertain" : "none",
    ...(known !== undefined ? { from: words.length - known.length } : {}),
  };
}

/** 班级前面常见的引导语；后面接的才是班级。 */
const LEAD_IN =
  /(?:我是|我叫|本人|来自|就读于|班级|专业|学院|书院|系|是|在|的|你好|您好|大[一二三四])$/u;

/** 简称：至少两个字、首字相同、其余的字按顺序都出现在班级名或专业名里。 */
function isAbbreviation(name: string, entry: ClassEntry): boolean {
  if (name.length < 2) {
    return false;
  }
  return entry.names.some((full) => {
    if (full.length <= name.length || full[0] !== name[0]) {
      return false;
    }
    let at = 0;
    for (const char of name) {
      at = full.indexOf(char, at) + 1;
      if (at === 0) {
        return false;
      }
    }
    return true;
  });
}

/** 结尾几个字与班级名 / 专业名只差一个字。 */
function typoOf(words: string, entry: ClassEntry): string[] {
  return entry.names.filter((name) => {
    const tail = words.slice(-name.length);
    if (name.length < 2 || tail.length !== name.length) {
      return false;
    }
    let differences = 0;
    for (let index = 0; index < name.length; index += 1) {
      differences += tail[index] === name[index] ? 0 : 1;
    }
    return differences === 1;
  });
}

/** 专业和班号都有，但没连在一起，或没写年级（「材化11班」）。 */
function findIncomplete(
  { text }: Compact,
  entries: readonly ClassEntry[],
): Span | undefined {
  // 「2211材化」「材料化学 张三 2211」：班号没有紧跟在专业后面
  const serial = /(?<!\p{N})\d{4}(?!\p{N})/u.exec(text);
  if (
    serial &&
    entries.some(
      (entry) =>
        entry.serial === serial[0] &&
        entry.names.some((name) => name.length >= 2 && text.includes(name)),
    )
  ) {
    return { start: serial.index, end: serial.index + 4 };
  }
  for (const match of text.matchAll(/([^\p{N}]{2,16}?)第?\d{1,2}班/gu)) {
    const words = match[1]!;
    if (
      entries.some(
        (entry) =>
          entry.names.some((name) => words.endsWith(name)) ||
          isAbbreviation(words, entry),
      )
    ) {
      return { start: match.index, end: match.index + match[0].length };
    }
  }
  return undefined;
}

/** 班级后面紧跟 1–7 位数字：既不是班号也不是学号。 */
function strayDigits({ text, boundary }: Compact, end: number): boolean {
  if (boundary[end]) {
    return false;
  }
  const digits = /^\p{N}+/u.exec(text.slice(end))?.[0] ?? "";
  return digits.length > 0 && digits.length < 8;
}

function overlaps(left: Span, right: Span): boolean {
  return left.start < right.end && right.start < left.end;
}

function entriesOf(roster: MemberRoster): ClassEntry[] {
  const cached = entriesCache.get(roster);
  if (cached) {
    return cached;
  }
  const entries = roster
    .listClasses()
    .map((className): ClassEntry => {
      const key = compactOf(normalize(className)).text;
      const [, prefix = "", serial = "", suffix = ""] =
        /^([^\p{N}]*)(\d{3,5})(.*)$/u.exec(key) ?? [];
      const major = compactOf(
        normalize(roster.infoFor(className)?.major ?? ""),
      ).text;
      return {
        className,
        key,
        names: [...new Set([prefix, major])].filter((name) => name.length > 0),
        serial,
        year: serial.slice(0, 2),
        number: serial ? Number(serial.slice(2)) : Number.NaN,
        hasSuffix: suffix.length > 0,
      };
    })
    .filter((entry) => entry.key.length > 0)
    .sort((left, right) => right.key.length - left.key.length);
  entriesCache.set(roster, entries);
  return entries;
}

const CHINESE_DIGITS = "一二三四五六七八九";

/** 全角转半角、小写，并把「十一班」这类中文班号换成数字。 */
function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/(十)?([一二三四五六七八九])?班/gu, (whole, ten, unit) => {
      if (!ten && !unit) {
        return whole;
      }
      const value =
        (ten ? 10 : 0) + (unit ? CHINESE_DIGITS.indexOf(unit) + 1 : 0);
      return `${value}班`;
    });
}

/** 只留文字和数字，同时记住每个字在原文的位置、前面有没有分隔。 */
function compactOf(text: string): Compact {
  let kept = "";
  const source: number[] = [];
  const boundary: boolean[] = [];
  let separated = true;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (!/[\p{L}\p{N}]/u.test(char)) {
      separated = true;
      continue;
    }
    kept += char;
    source.push(index);
    boundary.push(separated);
    separated = false;
  }
  return { text: kept, source, boundary };
}
