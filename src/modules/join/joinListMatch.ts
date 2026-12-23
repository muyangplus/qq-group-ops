import type { JoinListEntry } from "./joinListRepository.js";

/**
 * 申请人的回答和名单对不对得上。
 *
 * - `matched`：姓名在名单里，班级也一致（名单没写班级时只看姓名）；
 * - `class_mismatch`：姓名在名单里，写的是别的班；
 * - `class_unknown`：姓名在名单里，没认出写的是哪个班；
 * - `not_found`：名单里没有这个姓名；
 * - `unreadable`：没认出姓名。
 */
export type JoinListOutcome =
  | "matched"
  | "class_mismatch"
  | "class_unknown"
  | "not_found"
  | "unreadable";

export interface JoinListCheck {
  outcome: JoinListOutcome;
  /** 名单里不止一个人叫这个名字。 */
  sameName: boolean;
}

export interface JoinListQuery {
  answer: string;
  /** 从回答里识别到的姓名与规范班级名。 */
  name?: string | undefined;
  className?: string | undefined;
  /** 班级写得有歧义（例如写了好几个班）：不再按字面去对。 */
  classUncertain?: boolean | undefined;
  /** 把名单里的班级写法换成规范名；认不出时返回 `undefined`。 */
  canonicalClass: (written: string) => string | undefined;
}

/** 姓名 → 名单里叫这个名字的人。 */
export type JoinListIndex = ReadonlyMap<string, readonly JoinListEntry[]>;

export function indexJoinList(entries: readonly JoinListEntry[]): JoinListIndex {
  const index = new Map<string, JoinListEntry[]>();
  for (const entry of entries) {
    const key = compact(entry.name);
    index.set(key, [...(index.get(key) ?? []), entry]);
  }
  return index;
}

export function matchJoinList(
  index: JoinListIndex,
  query: JoinListQuery,
): JoinListCheck {
  const people = findPeople(index, query);
  if (!people) {
    return {
      outcome: query.name ? "not_found" : "unreadable",
      sameName: false,
    };
  }
  return { outcome: classOutcome(people, query), sameName: people.length > 1 };
}

/** 给审核员看的说明；不写出名单里的班级。 */
export function describeJoinListCheck({
  outcome,
  sameName,
}: JoinListCheck): string {
  const same = sameName ? "；名单里不止一个人叫这个名字" : "";
  return `${OUTCOME_TEXT[outcome]}${same}`;
}

const OUTCOME_TEXT: Record<JoinListOutcome, string> = {
  matched: "和本群名单对得上（只核对了填写的内容，不能证明是本人）",
  class_mismatch: "姓名在本群名单里，但填写的班级对不上",
  class_unknown: "姓名在本群名单里，但没认出填写的班级",
  not_found: "本群名单里没有这个姓名",
  unreadable: "没认出姓名，没法和本群名单核对",
};

function findPeople(
  index: JoinListIndex,
  { answer, name }: JoinListQuery,
): readonly JoinListEntry[] | undefined {
  if (name) {
    return index.get(compact(name));
  }
  // 少见姓氏、少数民族姓名认不出来：看名单里有没有哪个名字单独写在回答里
  const text = answer
    .normalize("NFKC")
    .replace(/(?<=\p{Script=Han})[·•‧](?=\p{Script=Han})/gu, "");
  const found = [...index.keys()].filter((key) => standsAlone(text, key));
  return found.length === 1 ? index.get(found[0]!) : undefined;
}

/** 前后没有连着别的汉字或字母，免得把「张三丰」当成「张三」。 */
function standsAlone(text: string, name: string): boolean {
  const lower = text.toLowerCase();
  for (
    let at = lower.indexOf(name);
    at >= 0;
    at = lower.indexOf(name, at + 1)
  ) {
    const before = lower.slice(0, at);
    const after = lower.slice(at + name.length);
    if (
      (!/\p{L}$/u.test(before) || /(?:姓名|名字|我叫|我是)$/u.test(before)) &&
      !/^\p{L}/u.test(after)
    ) {
      return true;
    }
  }
  return false;
}

function classOutcome(
  people: readonly JoinListEntry[],
  { answer, className, classUncertain, canonicalClass }: JoinListQuery,
): JoinListOutcome {
  const agrees = (written: string): boolean => {
    if (written === "") {
      return true;
    }
    const canonical = canonicalClass(written);
    // 两边都认得出规范名就只比规范名；班级库里没有的班才按字面对
    return className !== undefined && canonical !== undefined
      ? canonical === className
      : !classUncertain && writtenIn(answer, written);
  };
  if (people.some((person) => agrees(person.className))) {
    return "matched";
  }
  return className === undefined ? "class_unknown" : "class_mismatch";
}

const ENDS_WITH_DIGIT = /[\d一二三四五六七八九十]$/u;
const STARTS_WITH_DIGIT = /^[\d一二三四五六七八九十]/u;

/** 名单里的班级原样写在回答里；不能切在数字中间（`材化2211` 与 `材化22110`、`1班` 与 `11班`）。 */
function writtenIn(answer: string, className: string): boolean {
  const text = compact(answer);
  const key = compact(className);
  for (let at = text.indexOf(key); at >= 0; at = text.indexOf(key, at + 1)) {
    const before = text.slice(0, at);
    const after = text.slice(at + key.length);
    const splitsNumber =
      (ENDS_WITH_DIGIT.test(key) && STARTS_WITH_DIGIT.test(after)) ||
      (STARTS_WITH_DIGIT.test(key) && ENDS_WITH_DIGIT.test(before));
    if (!splitsNumber) {
      return true;
    }
  }
  return false;
}

/** 去掉空白、连接号和间隔号，忽略大小写与全角半角。 */
function compact(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s·•‧\-_—]+/gu, "");
}
