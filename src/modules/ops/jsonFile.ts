import { existsSync, readFileSync } from "node:fs";

/** 读一个 JSON 对象文件；缺文件 / 不是对象 → `undefined`，坏 JSON 抛给调用方决定怎么记。 */
export function readJsonRecord(file: string): Record<string, unknown> | undefined {
  if (!existsSync(file)) {
    return undefined;
  }
  const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : undefined;
}

/** 字符串字段；类型不对当空串。 */
export function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}
