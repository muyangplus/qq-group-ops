import type { ClassInfo, MemberRoster } from "./memberRoster.js";
import { looksLikeName, recognizeName } from "./nameRecognizer.js";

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
  /** 去掉分隔符与括号标注后的规范名。 */
  key: string;
  /** 规范名里班号前的文字。 */
  prefix: string;
  /** `prefix` 与专业全称（都不含标注）：写其中任何一个都算写对。 */
  names: string[];
  college: string;
  /** 标注：括号里的字（`师范`、`3+4`）、班号前的字母（`计算机Z2211`），或名字里自带的同类字样。 */
  tags: string[];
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

interface ClassIndex {
  entries: ClassEntry[];
  /** 索引里出现过的全部标注，长的在前。 */
  tags: string[];
  /** 专业与学院名（含、不含标注的写法都有）：不会是姓名。 */
  words: string[];
}

const indexCache = new WeakMap<MemberRoster, ClassIndex>();

export function recognizeAnswer(
  roster: MemberRoster,
  answer: string,
): RecognizedAnswer {
  const index = indexOf(roster);
  const { text, tags } = takeTags(
    joinSpacedOut(normalize(answer)),
    index,
  );
  const compact = compactOf(text);
  const found = recognizeClass(index, compact, tags);

  let rest = text;
  for (const { start, end } of found.spans) {
    const from = compact.source[start]!;
    const to = compact.source[end - 1]! + 1;
    rest = rest.slice(0, from) + " ".repeat(to - from) + rest.slice(to);
  }
  const { name, uncertain } = recognizeName(rest, index.words);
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

function recognizeClass(
  { entries, words }: ClassIndex,
  compact: Compact,
  tags: readonly string[],
): ClassResult {
  const resolved = findMentions(compact).map((found) => {
    const resolution = resolveMention(found, compact, entries, tags);
    return { ...resolution, mention: trimLeading(found, resolution, compact) };
  });
  const mentions = resolved.map(({ mention }) => mention);
  // 「文字 + 班号」的写法由 resolveMention 判断；这里只补规范名不是这种形式的班
  const exact = findExact(
    compact,
    entries.filter((entry) => entry.hasSuffix || entry.serial.length !== 4),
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
  const majorOnly = words.some((word) =>
    compact.text.includes(compactOf(word).text),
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
  /(?<!\p{N})(?:20)?(\d{2})级?([^\p{N}级]{1,40}?)(?:专业)?第?(\d{1,2})班?(?!\p{N})/gu;
const YEAR_MIDDLE =
  /([^\p{N}]{1,40}?)(?:专业)?(?:20)?(\d{2})级第?(\d{1,2})班?(?!\p{N})/gu;
const SERIAL_LAST = /([^\p{N}]{1,40})(\p{N}+)/gu;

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
    // 「计科 23-1」：班号只写一位，前面没补 0
    const isShort =
      serial === undefined &&
      isSplitShortSerial(compact, digitsStart, match[2]!);
    if (serial === undefined && !isShort) {
      continue;
    }
    // 「专业：材料化学 班级：2211」：字段名不是专业名的一部分
    const words = match[1]!.replace(/(?<=.)(?:专业|班级|班号)+$/u, "");
    const written = serial ?? match[2]!.slice(0, 3);
    const short = written.length === 6 ? written.slice(2) : written;
    let end = digitsStart + written.length;
    if (text[end] === "班") {
      end += 1;
    }
    add({
      start: match.index,
      end,
      words,
      wordsStart: match.index,
      ...(isShort ? {} : { serial: short }),
      year: short.slice(0, 2),
      number: Number(short.slice(2)),
    });
  }
  return mentions;
}

/** 两位年级、分隔、一位班号（`23-1`），后面没有连着别的数字。 */
function isSplitShortSerial(
  { boundary }: Compact,
  start: number,
  digits: string,
): boolean {
  return (
    digits.length >= 3 &&
    !boundary[start + 1] &&
    boundary[start + 2] === true &&
    (digits.length === 3 || boundary[start + 3] === true)
  );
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
  tags: readonly string[],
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
    const clean =
      from === 0 ||
      boundary[mention.wordsStart + from] === true ||
      isLeadIn(words.slice(0, from), hits, entries);
    if (strong.length > 0) {
      const picked = pickByTags(name, strong, tags);
      return clean && picked
        ? { ...picked, from }
        : { certainty: "uncertain", from };
    }
    // 「环工2214」对得上「环境类2214」，但库里另有「环工」的班：可能是写错班号
    const otherName = entries.some((other) => other.names.includes(name));
    // 「智能2211」既像「智能建造」也像「人工智能」：名字里连着出现这几个字的也算一个候选
    const similar = sameClass.filter(
      (entry) =>
        isAbbreviation(name, entry) ||
        entry.names.some((full) => full.includes(name)),
    );
    const entry = similar.length === 1 ? similar[0]! : undefined;
    if (!entry || !clean || otherName || !fitsTags(entry, tags)) {
      return { certainty: "uncertain", from };
    }
    return entry.hasSuffix
      ? { certainty: "uncertain", from }
      : { certainty: "inferred", entry, from };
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

/**
 * 多个班的名字都写得对时，用标注分出是哪一个。
 *
 * 没写标注、而同名同号还有带标注的班：选不带标注的那个，但只算推断。
 */
function pickByTags(
  name: string,
  hits: readonly ClassEntry[],
  tags: readonly string[],
): { certainty: ClassCertainty; entry: ClassEntry } | undefined {
  const usable = hits.filter((entry) => !entry.hasSuffix);
  if (usable.length < hits.length) {
    return undefined;
  }
  const only = (
    list: readonly ClassEntry[],
  ): ClassEntry | undefined => {
    if (list.length <= 1) {
      return list[0];
    }
    // 「化学2211」既是规范名、又是另一个班的专业全称：以规范名为准
    const canonical = list.filter((entry) => entry.prefix === name);
    return canonical.length === 1 ? canonical[0] : undefined;
  };
  if (tags.length > 0) {
    const entry = only(usable.filter((item) => fitsTags(item, tags)));
    return entry && { certainty: "exact", entry };
  }
  // 「物理师范2211」：标注已经写在名字里，不算漏写
  const plain = usable.filter((entry) =>
    entry.tags.every((tag) => name.includes(tag)),
  );
  const entry = only(plain.length > 0 ? plain : usable);
  return (
    entry && {
      certainty: plain.length === usable.length ? "exact" : "inferred",
      entry,
    }
  );
}

function fitsTags(entry: ClassEntry, tags: readonly string[]): boolean {
  return tags.every((tag) => entry.tags.includes(tag));
}

/**
 * 班级前面连着写的字是不是与班级无关：引导语、姓名，或这个班自己的学院 / 专业。
 *
 * 其余情况（「建筑电气2211」的「建筑」）说明申请人写的是另一个专业，不能只看后半截。
 */
function isLeadIn(
  before: string,
  hits: readonly ClassEntry[],
  entries: readonly ClassEntry[],
): boolean {
  if (LEAD_IN.test(before)) {
    return true;
  }
  if (
    hits.some((entry) =>
      [entry.college, ...entry.names].some(
        (word) => word.length > 0 && before.endsWith(word),
      ),
    )
  ) {
    return true;
  }
  const name = before.replace(/^(?:我是|我叫|本人|姓名|名字|叫|是)+/u, "");
  return (
    looksLikeName(name) &&
    !entries.some((entry) =>
      [entry.college, ...entry.names].some((word) =>
        word.includes(name.slice(0, 2)),
      ),
    )
  );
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
    return (
      full.length > name.length &&
      full[0] === name[0] &&
      isSubsequence(name, full)
    );
  });
}

/** `name` 的每个字按顺序都出现在 `full` 里。 */
function isSubsequence(name: string, full: string): boolean {
  let at = 0;
  for (const char of name) {
    at = full.indexOf(char, at) + 1;
    if (at === 0) {
      return false;
    }
  }
  return true;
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
  for (const match of text.matchAll(/([^\p{N}]{2,40}?)第?\d{1,2}班/gu)) {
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

function indexOf(roster: MemberRoster): ClassIndex {
  const cached = indexCache.get(roster);
  if (cached) {
    return cached;
  }
  const entries = roster
    .listClasses()
    .map((className): ClassEntry => {
      const info = roster.infoFor(className);
      const own = splitTags(normalize(className));
      const major = splitTags(normalize(info?.major ?? ""));
      const key = compactOf(own.base).text;
      const [, prefix = "", letters = "", serial = "", suffix = ""] =
        /^([^\p{N}]*?)((?<=\p{Script=Han})[a-z]+)?(\d{3,5})(.*)$/u.exec(key) ??
        [];
      return {
        className,
        key,
        prefix,
        names: [...new Set([prefix, compactOf(major.base).text])].filter(
          (name) => name.length > 0,
        ),
        college: compactOf(normalize(info?.college ?? "")).text,
        tags: [
          ...new Set([...own.tags, ...major.tags, ...(letters ? [letters] : [])]),
        ],
        serial,
        year: serial.slice(0, 2),
        number: serial ? Number(serial.slice(2)) : Number.NaN,
        hasSuffix: suffix.length > 0,
      };
    })
    .filter((entry) => entry.key.length > 0)
    .sort((left, right) => right.key.length - left.key.length);
  const words = [...roster.listMajors(), ...roster.listColleges()].flatMap(
    (word) => [normalize(word), splitTags(normalize(word)).base.trim()],
  );
  const tags = [...new Set(entries.flatMap((entry) => entry.tags))].sort(
    (left, right) => right.length - left.length,
  );
  // 有的班把标注写进了名字（`学前师范2211`，专业却是「学前教育」）：补成标注，才能和写全称的回答对上
  for (const entry of entries) {
    entry.tags.push(
      ...tags.filter(
        (tag) => !entry.tags.includes(tag) && entry.prefix.endsWith(tag),
      ),
    );
  }
  const index: ClassIndex = {
    entries,
    tags,
    words: [...new Set(words)]
      .filter((word) => word.length > 0)
      .sort((left, right) => right.length - left.length),
  };
  indexCache.set(roster, index);
  return index;
}

const BRACKETED = /[([{【〔]([^)\]}】〕]*)[)\]}】〕]/gu;

/** 「物流管理[3+4]」→ 「物流管理」 + 标注「3+4」。 */
function splitTags(text: string): { base: string; tags: string[] } {
  const tags = [...text.matchAll(BRACKETED)]
    .map((match) => match[1]!.trim())
    .filter((tag) => tag.length > 0);
  return { base: text.replace(BRACKETED, " "), tags };
}

/**
 * 取出回答里写到的标注，原位留空格（下标不变）。
 *
 * 标注里常有数字（`3+4`），不先拿掉会和班号混在一起。只认索引里有的标注；没带括号时后面要紧跟班号，
 * 而且不能是名字的一部分（「物理师范2211」本来就叫这个名字）。
 */
function takeTags(
  answer: string,
  { entries, tags: known }: ClassIndex,
): { text: string; tags: string[] } {
  const tags: string[] = [];
  let text = answer;
  for (const tag of known) {
    const pattern = new RegExp(
      `[([{【〔]\\s*${escapeRegExp(tag)}\\s*[)\\]}】〕]|${escapeRegExp(tag)}(?=[^\\p{L}\\p{N}]*\\p{N})`,
      "gu",
    );
    const next = text.replace(pattern, (whole, at: number) => {
      const upTo = compactOf(text.slice(0, at + whole.length)).text;
      const longest = (suffixOf: string, ending: string): number =>
        Math.max(
          0,
          ...entries
            .flatMap((entry) => entry.names)
            .filter((name) => name.endsWith(ending) && suffixOf.endsWith(name))
            .map((name) => name.length),
        );
      // 「数学与应用数学师范」：去掉标注后对得上更长的专业名，就不是「数学师范」
      const withTag = whole === tag ? longest(upTo, tag) : 0;
      const partOfName =
        withTag > 0 &&
        longest(upTo.slice(0, -tag.length), "") <= withTag - tag.length;
      return partOfName ? whole : " ".repeat(whole.length);
    });
    if (next !== text) {
      tags.push(tag);
      text = next;
    }
  }
  return { text, tags };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

const CHINESE_DIGITS = "一二三四五六七八九";

/** 全角转半角、小写，并把「十一班」这类中文班号换成数字（「张三班级」的「三」不是班号）。 */
function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/(十)?([一二三四五六七八九])?班(?!级)/gu, (whole, ten, unit) => {
      if (!ten && !unit) {
        return whole;
      }
      const value =
        (ten ? 10 : 0) + (unit ? CHINESE_DIGITS.indexOf(unit) + 1 : 0);
      return `${value}班`;
    });
}

/** 「材 化 2 2 1 1 张 三」：连续四个以上单字之间的空格去掉。 */
function joinSpacedOut(text: string): string {
  return text.replace(/(?<!\S)(?:\S\s+){3,}\S(?!\S)/gu, (run) =>
    run.replace(/\s+/gu, ""),
  );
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
