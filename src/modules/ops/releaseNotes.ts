import { readFileSync } from "node:fs";
import { join } from "node:path";

import { escapeCardText, singleLine } from "../../bot/cardTemplate.js";
import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";
import { compareVersions } from "../../kernel/versions.js";

const log = getLogger("release-notes");

/** 随安装包带来的变更日志（只读，不装到程序目录）。 */
export const RELEASE_NOTES_FILE = "CHANGELOG.md";
/** 卡片上最多列几条，几个版本合计。 */
const MAX_ITEMS = 12;
/** 每条最多多少字，超出截断。 */
const MAX_ITEM_LENGTH = 80;

interface VersionNotes {
  version: string;
  items: string[];
}

/**
 * 新版本提醒里的「更新内容」：列出比 `running` 新、到 `target` 为止的每一版。
 *
 * 只是附带信息，读不到或没写就返回空数组，不能影响更新。
 */
export function releaseNoteLines(
  unpackDir: string,
  target: string,
  running: string,
): string[] {
  let changelog: string;
  try {
    changelog = readFileSync(join(unpackDir, RELEASE_NOTES_FILE), "utf8");
  } catch (error) {
    log.debug("release notes unavailable", { target, error: formatError(error) });
    return [];
  }
  return renderReleaseNotes(
    parseChangelog(changelog).filter(
      ({ version, items }) => items.length > 0 && isIncluded(version, target, running),
    ),
  );
}

/** 目标版本总要列；中间跳过的版本只在两头都能比大小时才列。 */
function isIncluded(version: string, target: string, running: string): boolean {
  if (version === target) {
    return true;
  }
  const afterRunning = compareVersions(version, running);
  const beforeTarget = compareVersions(version, target);
  return (
    afterRunning !== undefined && beforeTarget !== undefined && afterRunning > 0 && beforeTarget < 0
  );
}

function renderReleaseNotes(versions: readonly VersionNotes[]): string[] {
  const total = versions.reduce((sum, { items }) => sum + items.length, 0);
  if (total === 0) {
    return [];
  }
  const lines = ["**更新内容**"];
  let left = MAX_ITEMS;
  for (const { version, items } of versions) {
    if (left === 0) {
      break;
    }
    if (versions.length > 1) {
      lines.push(`**v${version}**`);
    }
    const shown = items.slice(0, left);
    lines.push(...shown.map((item) => `- ${item}`));
    left -= shown.length;
  }
  if (total > MAX_ITEMS) {
    lines.push(`- 另有 ${total - MAX_ITEMS} 条，见 GitHub 上的 Release`);
  }
  return lines;
}

/** 按 `## [版本]` 分节；一条 `- ` 连同它的续行算一条，开头的 `>` 升级提示也算一条。 */
function parseChangelog(changelog: string): VersionNotes[] {
  const versions: VersionNotes[] = [];
  let raw: string[] = [];
  const flush = (): void => {
    versions.at(-1)?.items.push(...raw.map(summarize).filter((item) => item.length > 0));
    raw = [];
  };
  let continues = false;
  for (const line of changelog.split(/\r?\n/u)) {
    const heading = /^## (?:\[([^\]]+)\])?/u.exec(line);
    if (heading) {
      flush();
      versions.push({ version: heading[1] ?? "", items: [] });
      continues = false;
      continue;
    }
    const text = line.replace(/^(?:- |>)/u, "").trim();
    if (text.length === 0 || line.startsWith("#")) {
      continues = false;
    } else if (line.startsWith("- ") || (line.startsWith(">") && !continues)) {
      raw.push(text);
      continues = true;
    } else if (continues) {
      raw[raw.length - 1] += ` ${text}`;
    }
  }
  flush();
  return versions;
}

/** 一条只留第一句，去掉加粗、代码、链接和 ADR 编号。 */
function summarize(raw: string): string {
  const plain = singleLine(
    raw
      .replace(/\[([^\]]*)\]\([^)]*\)/gu, "$1")
      .replace(/https?:\/\/[^\s）)，。]+/gu, "")
      .replace(/（ADR-\d+[^）]*）/gu, "")
      .replace(/\*\*|`/gu, ""),
  ).replace(/(?<=[\p{Script=Han}，、；：]) (?=[\p{Script=Han}「（])/gu, "");
  const sentence = plain.split("。", 1)[0]!.trim();
  const characters = [...sentence];
  const short =
    characters.length > MAX_ITEM_LENGTH
      ? `${characters.slice(0, MAX_ITEM_LENGTH).join("")}…`
      : sentence;
  return escapeCardText(short);
}
