/**
 * 展示时区（卡片时间 + 日志时间）。
 *
 * 用户口径：**默认 UTC+8**（`Asia/Shanghai`），可用 env `TZ`（或 `TIMEZONE`）覆盖。
 *
 * - 数据库里**依旧存 UTC ISO**（`toISOString()`），只有展示层与日志换时区；
 * - 时区固定写死/由 env 注入，**不依赖宿主/容器时区**（否则本地与 CI 显示不一致，
 *   这类「跨环境不一致」在本项目已经踩过一次：中文排序用了宿主 locale）；
 * - 本模块**不 import logger**（logger 反过来要用它格式化日志时间，避免循环依赖）；
 *   非法时区的回落由调用方决定是否打日志。
 */

export const DEFAULT_DISPLAY_TIME_ZONE = "Asia/Shanghai";

let displayTimeZone = DEFAULT_DISPLAY_TIME_ZONE;

/** 设置展示时区；返回是否采纳（`false` = 值非法，已回落默认）。 */
export function setDisplayTimeZone(timeZone: string | undefined): boolean {
  const trimmed = timeZone?.trim() ?? "";
  if (trimmed.length === 0) {
    displayTimeZone = DEFAULT_DISPLAY_TIME_ZONE;
    return true;
  }
  try {
    // 非法时区会在 format 时抛 RangeError
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed }).format(new Date(0));
    displayTimeZone = trimmed;
    return true;
  } catch {
    displayTimeZone = DEFAULT_DISPLAY_TIME_ZONE;
    return false;
  }
}

export function currentDisplayTimeZone(): string {
  return displayTimeZone;
}

/** 卡片时间：`2026-09-26 22:15:58`（展示时区）。 */
export function formatDisplayTime(date: Date): string {
  return `${dateParts(date)}`;
}

/** 日志时间：`2026-09-26T22:15:58.884+08:00`（带偏移、可解析、无歧义）。 */
export function formatLogTime(date: Date): string {
  const millis = String(date.getUTCMilliseconds()).padStart(3, "0");
  return `${dateParts(date).replace(" ", "T")}.${millis}${offsetSuffix(date)}`;
}

/** 建一个格式化器要几十微秒，而每行日志都要用，所以留着，换了时区才重建。 */
let cachedFormatter: { timeZone: string; format: Intl.DateTimeFormat } | undefined;

function partsFormatter(): Intl.DateTimeFormat {
  if (cachedFormatter?.timeZone !== displayTimeZone) {
    cachedFormatter = {
      timeZone: displayTimeZone,
      format: new Intl.DateTimeFormat("en-CA", {
        timeZone: displayTimeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
    };
  }
  return cachedFormatter.format;
}

function dateParts(date: Date): string {
  const parts = partsFormatter().formatToParts(date);
  const get = (type: string): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

/** 展示时区里的日期（`YYYY-MM-DD`）、几点几分和星期（0 = 周日）。 */
export function displayClock(date: Date): {
  date: string;
  hour: number;
  minute: number;
  weekday: number;
} {
  const text = dateParts(date);
  const day = text.slice(0, 10);
  return {
    date: day,
    hour: Number(text.slice(11, 13)),
    minute: Number(text.slice(14, 16)),
    weekday: new Date(`${day}T00:00:00Z`).getUTCDay(),
  };
}

/** 展示时区里某天零点对应的时刻；`offsetDays` 往前（负数）或往后数几天。 */
export function displayDayStart(date: Date, offsetDays = 0): Date {
  const midnight = new Date(`${displayClock(date).date}T00:00:00Z`);
  midnight.setUTCDate(midnight.getUTCDate() + offsetDays);
  // 先按零点附近的偏移猜一次，再用猜到的时刻校正：夏令时切换日两次偏移可能不同
  const guess = new Date(midnight.getTime() - offsetMs(midnight));
  return new Date(midnight.getTime() - offsetMs(guess));
}

function offsetMs(date: Date): number {
  const local = Date.parse(`${dateParts(date).replace(" ", "T")}Z`);
  return local - Math.floor(date.getTime() / 1000) * 1000;
}

/** 该时刻在展示时区相对 UTC 的偏移，形如 `+08:00`。 */
function offsetSuffix(date: Date): string {
  const local = new Date(`${dateParts(date).replace(" ", "T")}Z`);
  const minutes = Math.round((local.getTime() - date.getTime()) / 60_000);
  const sign = minutes >= 0 ? "+" : "-";
  const absolute = Math.abs(minutes);
  const hours = String(Math.floor(absolute / 60)).padStart(2, "0");
  const rest = String(absolute % 60).padStart(2, "0");
  return `${sign}${hours}:${rest}`;
}
