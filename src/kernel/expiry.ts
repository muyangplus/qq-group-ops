import { formatDisplayTime } from "./timeFormat.js";

/** 黑名单与权限的到期时间（ADR-0103）：按天填，不填就是永久。 */

export const EXPIRY_DAYS_MAX = 3650;

export const EXPIRY_DAYS_ERROR = `天数必须为 1 到 ${EXPIRY_DAYS_MAX} 的整数，不填表示永久。`;

const DAY_MS = 24 * 60 * 60 * 1000;

/** 指令里的「30天」「30d」→ 天数；不是这种写法返回 `undefined`（范围由 `isExpiryDays` 判）。 */
export function parseDaysToken(token: string | undefined): number | undefined {
  const match = /^(\d+)(?:天|d)$/iu.exec(token?.trim() ?? "");
  return match ? Number(match[1]) : undefined;
}

export function isExpiryDays(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= EXPIRY_DAYS_MAX
  );
}

/** 从现在起 N 天后；`undefined` = 永久。 */
export function expiryAfterDays(
  days: number | undefined,
  now: Date = new Date(),
): Date | undefined {
  return days === undefined ? undefined : new Date(now.getTime() + days * DAY_MS);
}

export function isExpired(expiresAt: Date | undefined, now: Date): boolean {
  return expiresAt !== undefined && expiresAt <= now;
}

/** 「2027-01-22 09:30 到期」；永久时返回 `undefined`。 */
export function expiryText(expiresAt: Date | undefined): string | undefined {
  return expiresAt && `${formatDisplayTime(expiresAt)} 到期`;
}

/** 库里的可空时间列（SQLite 给字符串，PostgreSQL 给 Date）。 */
export function dateOrUndefined(
  value: string | Date | null | undefined,
): Date | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  return value instanceof Date ? value : new Date(value);
}
