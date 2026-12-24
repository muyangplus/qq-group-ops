import { runInNewContext } from "node:vm";

/** 试跑用的文字长度：正常写法几毫秒就跑完，`(a+)+$` 这类会指数级变慢。 */
const PROBE_LENGTH = 200;
const PROBE_TIMEOUT_MS = 500;
const MAX_PATTERN_PROBES = 12;

/**
 * 这条正则会不会在某些消息上卡死（回溯爆炸）。
 *
 * 正则在主线程上跑，卡住一条，所有群都没有响应，所以保存前先限时试跑。
 * 用重复的字符和正则里出现过的词去试，能认出常见的危险写法，不保证认出全部。
 */
export function isRunawayRegex(pattern: string): boolean {
  const words = pattern.match(/[\p{Script=Han}a-z0-9]+/giu) ?? [];
  const fromPattern = new Set([...words, ...words.flatMap((word) => [...word])]);
  const units = new Set([
    "a",
    "1",
    " ",
    "中",
    ...[...fromPattern].slice(0, MAX_PATTERN_PROBES),
  ]);
  const texts = [...units].map(
    (unit) => `${unit.repeat(Math.ceil(PROBE_LENGTH / unit.length))}!`,
  );
  try {
    runInNewContext(
      "const regex = new RegExp(pattern, 'iu'); for (const text of texts) regex.test(text);",
      { pattern, texts },
      { timeout: PROBE_TIMEOUT_MS },
    );
    return false;
  } catch (error) {
    if ((error as { code?: unknown }).code === "ERR_SCRIPT_EXECUTION_TIMEOUT") {
      return true;
    }
    throw error;
  }
}
