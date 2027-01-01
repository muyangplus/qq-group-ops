/**
 * 标准 5 段 cron（分 时 日 月 周，本地时区）的解析、命中判定与「后 N 次执行时间」。
 *
 * 纯函数，不知道「定时发言」是什么；业务口径（默认算几次、错过不补发）由调用方决定。
 */

/**
 * 解析后的 cron（5 段：分 时 日 月 周）。
 *
 * 语义按**标准 cron**（本地时区）：
 * - `日` 与 `周` 都没限定时，任意一天都算命中；
 * - 只限定其中一个时，看那个字段；
 * - **两个都限定**时按「满足任一」——`0 0 1 * 1` = 每月 1 日**或**每周一。
 *   （这是 vixie cron 的既有语义，写进 ADR-0062，避免各人对齐不上。）
 */
export interface CronSpec {
  readonly minutes: readonly number[];
  readonly hours: readonly number[];
  readonly daysOfMonth: readonly number[];
  readonly months: readonly number[];
  readonly daysOfWeek: readonly number[];
  readonly domRestricted: boolean;
  readonly dowRestricted: boolean;
}

export type CronParseResult =
  | { ok: true; spec: CronSpec }
  | { ok: false; error: string };

/** 「下次执行时间」最多往后找多少天（约 25 年，够覆盖 5 次 2 月 29 日）。 */
const NEXT_SCAN_MAX_DAYS = 9_500;
/** 「下次执行时间」一次最多算几条（防前端传个大数把 CPU 拖住）。 */
export const MAX_NEXT_TIMES = 10;
/** 「下次执行时间」默认算几条（用户 2026-10-03 要求：配置 / 查询时给后五次）。 */
export const ANNOUNCEMENT_NEXT_TIMES = 5;

/* -------------------------------- 解析 -------------------------------- */

interface CronField {
  readonly name: string;
  readonly min: number;
  readonly max: number;
}

/** 5 段的顺序与取值范围；星期的 0 与 7 都是周日，解析后再归一。 */
const MINUTE: CronField = { name: "分钟", min: 0, max: 59 };
const HOUR: CronField = { name: "小时", min: 0, max: 23 };
const DAY: CronField = { name: "日", min: 1, max: 31 };
const MONTH: CronField = { name: "月", min: 1, max: 12 };
const WEEKDAY: CronField = { name: "星期", min: 0, max: 7 };

type Failure = { ok: false; error: string };
type FieldResult = { ok: true; values: number[]; wildcard: boolean } | Failure;
type RangeResult =
  | { ok: true; start: number; end: number; wildcard: boolean }
  | Failure;

const fail = (error: string): Failure => ({ ok: false, error });

/** 解析 5 段 cron（分 时 日 月 周）；失败给出可直接展示的中文原因。 */
export function parseCronExpression(expression: string): CronParseResult {
  const raw = expression.trim();
  if (raw.length === 0) {
    return fail("cron 不能为空，需填写 5 段：分 时 日 月 周");
  }
  if (raw.startsWith("@")) {
    return fail(`不支持 ${raw} 这类宏，请填写 5 段：分 时 日 月 周`);
  }
  const fields = raw.split(/\s+/u);
  if (fields.length !== 5) {
    return fail(
      `cron 必须为 5 段（分 时 日 月 周），收到 ${fields.length} 段：${raw}`,
    );
  }
  const [minuteText, hourText, dayText, monthText, weekText] = fields as [
    string,
    string,
    string,
    string,
    string,
  ];
  const minute = parseField(minuteText, MINUTE);
  if (!minute.ok) {
    return minute;
  }
  const hour = parseField(hourText, HOUR);
  if (!hour.ok) {
    return hour;
  }
  const day = parseField(dayText, DAY);
  if (!day.ok) {
    return day;
  }
  const month = parseField(monthText, MONTH);
  if (!month.ok) {
    return month;
  }
  const week = parseField(weekText, WEEKDAY);
  if (!week.ok) {
    return week;
  }
  return {
    ok: true,
    spec: {
      minutes: minute.values,
      hours: hour.values,
      daysOfMonth: day.values,
      months: month.values,
      daysOfWeek: sortedUnique(week.values.map((value) => value % 7)),
      domRestricted: !day.wildcard,
      dowRestricted: !week.wildcard,
    },
  };
}

/**
 * 解析一个 cron 字段：支持 `*`、单值、区间 `a-b`、步长（星号或区间后接 `/n`）、逗号列表。
 *
 * 明确**不支持**名字（`MON` / `JAN`）与 `?` / `L` / `#` 这些扩展——报错时把人话写清楚，
 * 比「解析不出来」有用。
 */
function parseField(raw: string, field: CronField): FieldResult {
  const values: number[] = [];
  let wildcard = false;
  for (const piece of raw.split(",")) {
    const part = piece.trim();
    if (part.length === 0) {
      return fail(`${field.name}字段中存在空项：${raw}`);
    }
    const slash = part.indexOf("/");
    const hasStep = slash >= 0;
    const step = hasStep ? parseStep(part.slice(slash + 1), field) : 1;
    if (typeof step !== "number") {
      return step;
    }
    const range = parseRange(hasStep ? part.slice(0, slash) : part, hasStep, field);
    if (!range.ok) {
      return range;
    }
    wildcard ||= range.wildcard;
    for (let value = range.start; value <= range.end; value += step) {
      values.push(value);
    }
  }
  return { ok: true, values: sortedUnique(values), wildcard };
}

function parseStep(text: string, field: CronField): number | Failure {
  if (!/^\d+$/u.test(text)) {
    return fail(`${field.name}字段的步长必须为正整数（收到：${text}）`);
  }
  const step = Number.parseInt(text, 10);
  return step > 0 ? step : fail(`${field.name}字段的步长必须 ≥1（收到：${text}）`);
}

/** 步长前面的那一段：`*` / `a-b` / 单值。 */
function parseRange(
  body: string,
  hasStep: boolean,
  field: CronField,
): RangeResult {
  if (body === "*") {
    return { ok: true, start: field.min, end: field.max, wildcard: true };
  }
  const bounds = body.split("-");
  if (bounds.length > 2) {
    return fail(`${field.name}字段的区间格式不正确：${body}`);
  }
  const numbers = bounds.map((text) => parseIntInRange(text, field));
  const start = numbers[0];
  const last = numbers[numbers.length - 1];
  if (start === undefined || last === undefined) {
    return fail(
      `${field.name}字段必须为 ${field.min}–${field.max} 之间的整数（收到：${body}）`,
    );
  }
  if (start > last) {
    return fail(`${field.name}字段的区间必须从小到大（收到：${body}）`);
  }
  // `5/10` = 从 5 开始、每 10 一个，直到字段上限（标准 cron 的写法）
  const end = bounds.length === 1 && hasStep ? field.max : last;
  return { ok: true, start, end, wildcard: false };
}

function parseIntInRange(text: string, field: CronField): number | undefined {
  if (!/^\d+$/u.test(text)) {
    return undefined;
  }
  const value = Number.parseInt(text, 10);
  return value >= field.min && value <= field.max ? value : undefined;
}

function sortedUnique(values: readonly number[]): number[] {
  return [...new Set(values)].sort((left, right) => left - right);
}

/* -------------------------------- 命中 -------------------------------- */

/**
 * 这一分钟是否命中 cron（**分钟粒度**）。
 *
 * 调度器就用它判断「本轮该不该发」：进程停了几小时也不会补发 —— 只有当前这一分钟
 * 命中才算到点（ADR-0062 的「错过不补发」）。
 */
export function cronMatches(spec: CronSpec, at: Date): boolean {
  return (
    spec.minutes.includes(at.getMinutes()) &&
    spec.hours.includes(at.getHours()) &&
    dateMatches(spec, at)
  );
}

/** 月 / 日 / 周的命中判定（日与周都限定时「满足任一」，见 `CronSpec`）。 */
function dateMatches(spec: CronSpec, at: Date): boolean {
  if (!spec.months.includes(at.getMonth() + 1)) {
    return false;
  }
  const day = spec.daysOfMonth.includes(at.getDate());
  const week = spec.daysOfWeek.includes(at.getDay());
  if (spec.domRestricted && spec.dowRestricted) {
    return day || week;
  }
  if (spec.domRestricted) {
    return day;
  }
  return spec.dowRestricted ? week : true;
}

/* ------------------------------ 后 N 次时间 ------------------------------ */

/**
 * 从 `from` 往后算 `count` 个执行时刻（本地时区，**严格晚于 `from` 所在的那一分钟**）。
 *
 * 逐日推进而不是逐分钟推进：像 `0 0 29 2 *`（闰年）这种要跨好几年，逐分钟会白跑几百万次，
 * 而像 `0 0 30 2 *`（2 月 30 日，永远不触发）必须能**快速**返回空数组而不是挂住。
 */
export function nextFireTimes(
  spec: CronSpec,
  from: Date,
  count: number,
): Date[] {
  const wanted = Math.max(0, Math.min(count, MAX_NEXT_TIMES));
  const result: Date[] = [];
  if (wanted === 0) {
    return result;
  }
  const [year, month, date] = [from.getFullYear(), from.getMonth(), from.getDate()];
  const threshold = new Date(
    year,
    month,
    date,
    from.getHours(),
    from.getMinutes(),
  ).getTime();
  for (let offset = 0; offset < NEXT_SCAN_MAX_DAYS; offset += 1) {
    const day = new Date(year, month, date + offset);
    if (!dateMatches(spec, day)) {
      continue;
    }
    for (const candidate of timesOfDay(spec, day)) {
      if (candidate.getTime() <= threshold) {
        continue;
      }
      result.push(candidate);
      if (result.length >= wanted) {
        return result;
      }
    }
  }
  return result;
}

function* timesOfDay(spec: CronSpec, day: Date): Generator<Date> {
  for (const hour of spec.hours) {
    for (const minute of spec.minutes) {
      yield new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        hour,
        minute,
      );
    }
  }
}

/** 便捷版：给一段 cron 文本，直接要「后 N 次执行时间」（非法表达式返回空数组）。 */
export function nextTimesOfCron(
  expression: string,
  from: Date,
  count = ANNOUNCEMENT_NEXT_TIMES,
): Date[] {
  const parsed = parseCronExpression(expression);
  return parsed.ok ? nextFireTimes(parsed.spec, from, count) : [];
}

/** 本地时间 `YYYY-MM-DD HH:mm`（同时充当「触发时刻」的去重键）。 */
export function minuteKeyOf(at: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return (
    `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ` +
    `${pad(at.getHours())}:${pad(at.getMinutes())}`
  );
}
