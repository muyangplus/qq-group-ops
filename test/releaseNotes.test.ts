import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { RELEASE_NOTES_FILE, releaseNoteLines } from "../src/modules/ops/releaseNotes.js";

const CHANGELOG = `# Changelog

说明文字。

## [Unreleased]

- 尚未发布的

## [1.9.0] - 2026-12-28

> **升级提示**：先备份。
> 再升级。

### 新增

- **提醒附上更新内容**（ADR-0115）：列出已修改什么，
  续行也算。第二句不要。
- 打开 \`/config\` 看[说明](https://example.com/a)

## [1.8.0] - 2026-12-27

### 修复

- 修了一个问题

## [1.7.0] - 2026-12-26

- 正在运行的版本
`;

describe("新版本提醒的更新内容", () => {
  let dir: string;
  const write = (text: string): void => writeFileSync(join(dir, RELEASE_NOTES_FILE), text, "utf8");

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "qqops-notes-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("列出从当前版本之后到新版本的每一版，不含未发布和已在运行的", () => {
    write(CHANGELOG);
    expect(releaseNoteLines(dir, "1.9.0", "1.7.0")).toEqual([
      "**更新内容**",
      "**v1.9.0**",
      "- 升级提示：先备份",
      "- 提醒附上更新内容：列出已修改什么，续行也算",
      "- 打开 /config 看说明",
      "**v1.8.0**",
      "- 修了一个问题",
    ]);
  });

  it("只有一版时不写版本号；当前版本无法识别时只列目标版本", () => {
    write(CHANGELOG);
    const only = ["**更新内容**", "- 修了一个问题"];
    expect(releaseNoteLines(dir, "1.8.0", "1.7.0")).toEqual(only);
    expect(releaseNoteLines(dir, "1.8.0", "unknown")).toEqual(only);
  });

  it("条数和字数都有上限，并说明还剩几条", () => {
    const items = Array.from({ length: 15 }, () => `- ${"长".repeat(90)}`).join("\n");
    write(`## [1.8.0]\n\n${items}\n`);
    const lines = releaseNoteLines(dir, "1.8.0", "1.7.0");
    expect(lines).toHaveLength(14);
    expect(lines[1]).toBe(`- ${"长".repeat(80)}…`);
    expect(lines.at(-1)).toBe("- 另有 3 条，见 GitHub 上的 Release");
  });

  it("没有变更日志或未填写这一版时不附", () => {
    expect(releaseNoteLines(dir, "1.8.0", "1.7.0")).toEqual([]);
    write(CHANGELOG);
    expect(releaseNoteLines(dir, "2.0.0", "1.9.0")).toEqual([]);
  });
});
