import { describe, expect, it } from "vitest";

import { decodeText, guessColumns, parseTable, pickEntries } from "@/views/rules/joinListTable";

const pick = (text: string) => {
  const rows = parseTable(text);
  return pickEntries(rows, guessColumns(rows));
};
const EXPECTED = [
  { name: "张三", className: "材化2211" },
  { name: "李四", className: "材化2212" },
];

/** 都是编的名字和学号。 */
describe("从表格里挑姓名和班级", () => {
  it.each([
    ["有表头的 Excel 粘贴", "序号\t学号\t姓名\t班级\n1\t10000000001\t张三\t材化2211\n2\t10000000002\t李四\t材化2212\n"],
    ["没有表头", "10000000001\t张三\t材化2211\n10000000002\t李四\t材化2212"],
    ["CSV", "\uFEFF姓名,行政班级\r\n张三,材化2211\r\n李四,材化2212\r\n"],
    ["空格分隔", "张三 材化2211\n李四  材化2212"],
  ])("%s，学号不带出来", (_name, text) => {
    expect(pick(text)).toEqual({ entries: EXPECTED, skipped: 0 });
  });

  it("只有姓名；未填写姓名的行跳过并计数", () => {
    expect(pick("张三\n李四")).toEqual({
      entries: [
        { name: "张三", className: "" },
        { name: "李四", className: "" },
      ],
      skipped: 0,
    });
    expect(pick("姓名\t班级\n张三\t材化2211\n\t材化2212").skipped).toBe(1);
  });

  it("引号里的逗号、换行和双引号", () => {
    expect(parseTable('姓名,备注\n张三,"a,b\n""c"""')).toEqual([
      ["姓名", "备注"],
      ["张三", 'a,b\n"c"'],
    ]);
  });

  it("无法识别姓名那一列时交给人选", () => {
    expect(guessColumns(parseTable("a1\tb\na2\tc")).name).toBe(-1);
  });

  it("GBK 的文件也能读", () => {
    const gbk = new Uint8Array([0xd5, 0xc5, 0xc8, 0xfd]);
    expect(decodeText(gbk.buffer)).toBe("张三");
    expect(decodeText(new TextEncoder().encode("张三").buffer as ArrayBuffer)).toBe("张三");
  });
});
