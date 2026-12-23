import { formatDateTime } from "@/lib/format";

/** 黑名单和群里权限的到期时间；上限与后端一致。 */
export const EXPIRY_DAYS_MAX = 3650;

/** 自己填的天数；不是 1 到上限之间的整数时返回 `null`。 */
export function parseExpiryDays(text: string): number | null {
  const value = text.trim();
  const days = /^\d+$/.test(value) ? Number(value) : 0;
  return days >= 1 && days <= EXPIRY_DAYS_MAX ? days : null;
}

/** `2027-01-22 09:30 到期`；永久时是空串。 */
export function expiryText(expiresAt: string | undefined): string {
  return expiresAt === undefined ? "" : `${formatDateTime(expiresAt).slice(0, 16)} 到期`;
}

/** 确认弹窗里的说法：`30 天后自动取消` / `永久`。 */
export function expiryTermText(days: number | null | undefined): string {
  return typeof days === "number" ? `${days} 天后自动取消` : "永久有效，直到手动取消";
}
