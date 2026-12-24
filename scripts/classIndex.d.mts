export interface ClassIndex {
  generatedAt: string;
  source: string;
  yearFrom: number;
  yearTo: number;
  classes: string[];
  majors: string[];
  colleges: string[];
  classInfo: Record<string, { major: string; college: string; year: string }>;
  collegeMajors: Record<string, string[]>;
  majorColleges: Record<string, string>;
}

export function parseYears(spec: string): { from: number; to: number };
export function buildClassIndex(
  raw: unknown,
  options: { from: number; to: number; source: string },
): { index: ClassIndex; skipped: number; total: number };
export function writeClassIndexJson(index: ClassIndex, outFile: string): void;
export function writeClassIndexSqlite(index: ClassIndex, sqliteFile: string): void;
