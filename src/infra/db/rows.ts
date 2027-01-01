import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";

const log = getLogger("rows");

/**
 * 逐行换算，读不出来的那行跳过并记日志。
 *
 * 只用于少一行也不影响判断的数据：一行坏了不该让整个模块停用。
 */
export function mapReadableRows<Row, Item>(
  table: string,
  rows: readonly Row[],
  map: (row: Row) => Item,
): Item[] {
  return rows.flatMap((row, index) => {
    try {
      return [map(row)];
    } catch (error) {
      log.error("unreadable row skipped", { table, index, error: formatError(error) });
      return [];
    }
  });
}

/** 换成已有的同一份文字，见 `textSharer`。 */
export type TextSharer = <T extends string>(text: T) => T;

/** 只读几行时用：原样返回，不值得去重。 */
export const keepText: TextSharer = (text) => text;

/**
 * 相同的文字只留一份。
 *
 * 数据库每读一行都会新建字符串，几万行里的群 ID、用户 ID 和动作名其实就那么些。
 * 整表载入时用它，省内存，之后按 ID 查找也更快。每次载入新建一个，用完就丢。
 */
export function textSharer(): TextSharer {
  const seen = new Map<string, string>();
  return <T extends string>(text: T): T => {
    const known = seen.get(text);
    if (known !== undefined) {
      return known as T;
    }
    seen.set(text, text);
    return text;
  };
}
