import { readFile } from "node:fs/promises";

import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";

const log = getLogger("member-roster");

export interface ClassInfo {
  major: string;
  college: string;
  year: string;
}

export interface ClassMatch {
  className: string;
  info: ClassInfo | undefined;
}

/**
 * 班级库。
 *
 * 数据来自 `pnpm class:index`（把教务导出的原始 JSON 过滤成 22-26 级的班级/专业索引）。
 * 索引缺失时返回 `undefined`，对应的入群规则会退化为「人工审核」，不会误放行。
 */
export class MemberRoster {
  private readonly classes: readonly string[];
  private readonly classInfo: ReadonlyMap<string, ClassInfo>;
  private readonly majors: readonly string[];

  private constructor(
    classes: readonly string[],
    classInfo: ReadonlyMap<string, ClassInfo>,
    majors: readonly string[],
  ) {
    // 长班级名优先，避免「材化2211」被更短的别名抢先匹配
    this.classes = [...classes].sort((a, b) => b.length - a.length);
    this.classInfo = classInfo;
    this.majors = majors;
  }

  public static async load(filePath: string): Promise<MemberRoster | undefined> {
    let text: string;
    try {
      text = await readFile(filePath, "utf8");
    } catch (error) {
      if (isNotFound(error)) {
        log.warn("班级索引不存在，入群规则将退化为人工审核", {
          file: filePath,
          hint: "运行 pnpm class:index 生成",
        });
        return undefined;
      }
      throw error;
    }

    try {
      return MemberRoster.fromIndex(JSON.parse(text));
    } catch (error) {
      log.error("班级索引解析失败", {
        file: filePath,
        error: formatError(error),
      });
      return undefined;
    }
  }

  public static fromIndex(raw: unknown): MemberRoster {
    if (!isRecord(raw)) {
      throw new Error("班级索引必须是对象");
    }
    const classes = Array.isArray(raw.classes)
      ? raw.classes.filter((item): item is string => typeof item === "string")
      : [];
    const majors = Array.isArray(raw.majors)
      ? raw.majors.filter((item): item is string => typeof item === "string")
      : [];

    const classInfo = new Map<string, ClassInfo>();
    if (isRecord(raw.classInfo)) {
      for (const [className, value] of Object.entries(raw.classInfo)) {
        if (!isRecord(value)) {
          continue;
        }
        const major = typeof value.major === "string" ? value.major : "";
        const college = typeof value.college === "string" ? value.college : "";
        const year = typeof value.year === "string" ? value.year : "";
        classInfo.set(className, { major, college, year });
      }
    }

    return new MemberRoster(
      classes,
      classInfo,
      majors,
    );
  }

  public get classCount(): number {
    return this.classes.length;
  }

  public get majorCount(): number {
    return this.majors.length;
  }

  public hasClass(className: string): boolean {
    return this.classInfo.has(className) || this.classes.includes(className);
  }

  public infoFor(className: string): ClassInfo | undefined {
    return this.classInfo.get(className);
  }

  /** 班级库里出现的所有学院（去重排序），用于 `/profile set` 自动识别与别名表。 */
  public listColleges(): string[] {
    const colleges = new Set<string>();
    for (const info of this.classInfo.values()) {
      if (info.college.length > 0) {
        colleges.add(info.college);
      }
    }
    return [...colleges].sort((a, b) => b.length - a.length);
  }

  /** 全部班级名（长名在前）。 */
  public listClasses(): readonly string[] {
    return this.classes;
  }

  /** 班级库里出现的所有专业（去重排序）。 */
  public listMajors(): string[] {
    return [...this.majors];
  }

  /** 找出文本里出现的学院名（最长优先）。 */
  public findCollegeIn(text: string): string | undefined {
    const compact = compactText(text);
    for (const college of this.listColleges()) {
      if (compact.includes(compactText(college))) {
        return college;
      }
    }
    return undefined;
  }

  /** 找出文本里的班级规范名（忽略空白差异）；入群回答的灵活识别见 `answerRecognizer.ts`。 */
  public findClassIn(text: string): ClassMatch | undefined {
    const compact = compactText(text);
    for (const className of this.classes) {
      if (compact.includes(className)) {
        return { className, info: this.classInfo.get(className) };
      }
    }
    return undefined;
  }
}

/** 去掉所有空白后的文本：班级/学院匹配统一忽略空格差异。 */
export function compactText(text: string): string {
  return text.replace(/\s+/gu, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}
