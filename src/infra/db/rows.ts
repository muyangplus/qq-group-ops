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
