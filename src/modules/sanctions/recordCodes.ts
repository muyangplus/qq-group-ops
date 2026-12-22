import {
  reserveGlobalCode,
  SHORT_CODE_LENGTH,
} from "../identity/shortCodes.js";

/** 处罚 / 申诉记录的随机短码（展示为 `#A1B2C3`）。 */

/** 碰撞时的重试次数（内存表查重，正常一次就成）。 */
const MAX_CODE_ATTEMPTS = 20;

/**
 * 生成一个没用过的短码。
 *
 * 走全局码池，与申请 / 活动等其它短码不重码；`randomInt` 只给测试注入，注入后不参与码池。
 */
export function generateRecordCode(
  kind: string,
  isTaken: (code: string) => boolean,
  randomInt?: (max: number) => number,
): string {
  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
    const candidate = reserveGlobalCode(SHORT_CODE_LENGTH, randomInt);
    if (!isTaken(candidate)) {
      return candidate;
    }
  }
  throw new Error(`${kind}短码生成失败：连续碰撞，请检查随机源`);
}

/** `#abc123` / `abc123` → `ABC123`。 */
export function normalizeRecordCode(
  code: string | undefined,
): string | undefined {
  const trimmed = code?.trim().replace(/^#/u, "").trim();
  return trimmed ? trimmed.toUpperCase() : undefined;
}
