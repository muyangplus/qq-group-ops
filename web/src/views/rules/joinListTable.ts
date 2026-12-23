import type { JoinListEntry } from "@/api/admin";

/**
 * 从表格里挑出姓名和班级（纯函数，只在浏览器里跑）。
 *
 * 学号等其他列不会提交给机器人。
 */

export interface ListColumns {
  /** 第一行是不是表头。 */
  header: boolean;
  /** 姓名在第几列；-1 = 没认出来。 */
  name: number;
  /** 班级在第几列；-1 = 没有。 */
  className: number;
}

/** 从 Excel 复制来的（制表符）、CSV，或一行一个人用空格隔开的，都能拆。 */
export function parseTable(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, "");
  const separator = body.includes("\t") ? "\t" : body.includes(",") ? "," : undefined;
  const rows = separator ? splitCells(body, separator) : splitLoose(body);
  return rows
    .map((row) => row.map((cell) => cell.trim()))
    .filter((row) => row.some((cell) => cell !== ""));
}

function splitLoose(text: string): string[][] {
  return text.split(/\r?\n/).map((line) => line.trim().split(/[\s，、;；]+/));
}

/** 带引号的单元格里可以有分隔符和换行。 */
function splitCells(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]!;
    if (quoted) {
      if (char !== '"') {
        cell += char;
      } else if (text[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else {
        quoted = false;
      }
    } else if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === separator || char === "\n") {
      row.push(cell);
      cell = "";
      if (char === "\n") {
        rows.push(row);
        row = [];
      }
    } else if (char !== "\r") {
      cell += char;
    }
  }
  return [...rows, [...row, cell]];
}

const NAME_HEADER = /^(?:学生|成员)?(?:姓名|名字)$/;
const CLASS_HEADER = /班级|行政班|教学班|^班$/;
/** 两到四个汉字，或带间隔号的姓名。 */
const NAME_CELL = /^(?:\p{Script=Han}{2,4}|\p{Script=Han}+(?:[·•‧]\p{Script=Han}+)+)$/u;
const CLASS_CELL = /(?=.*\D)(?=.*\d)|班$/;

/** 先看表头；没有表头就看每列的内容像什么。 */
export function guessColumns(rows: readonly string[][]): ListColumns {
  const first = rows[0] ?? [];
  const named = first.findIndex((cell) => NAME_HEADER.test(cell));
  if (named >= 0) {
    return {
      header: true,
      name: named,
      className: first.findIndex((cell) => CLASS_HEADER.test(cell)),
    };
  }
  const name = bestColumn(rows, NAME_CELL, -1);
  return { header: false, name, className: bestColumn(rows, CLASS_CELL, name) };
}

/** 超过一半的格子都像才算；一样多时取靠前的。 */
function bestColumn(rows: readonly string[][], pattern: RegExp, taken: number): number {
  let best = -1;
  let most = rows.length / 2;
  for (let column = 0; column < columnCount(rows); column += 1) {
    const hits = rows.filter((row) => pattern.test(row[column] ?? "")).length;
    if (column !== taken && hits > most) {
      best = column;
      most = hits;
    }
  }
  return best;
}

export function columnCount(rows: readonly string[][]): number {
  return rows.reduce((most, row) => Math.max(most, row.length), 0);
}

/** 取出要提交的两列；没写姓名的行跳过，并说明跳过几行。 */
export function pickEntries(
  rows: readonly string[][],
  { header, name, className }: ListColumns,
): { entries: JoinListEntry[]; skipped: number } {
  const body = header ? rows.slice(1) : rows;
  const entries = body
    .map((row) => ({
      name: row[name] ?? "",
      className: className < 0 ? "" : (row[className] ?? ""),
    }))
    .filter((entry) => entry.name !== "");
  return { entries, skipped: body.length - entries.length };
}

/** Excel 存的 CSV 在中文 Windows 上多半是 GBK，不是 UTF-8。 */
export function decodeText(data: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("gb18030").decode(data);
  }
}
