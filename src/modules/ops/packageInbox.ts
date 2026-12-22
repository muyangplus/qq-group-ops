import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
} from "node:fs";
import { basename, join } from "node:path";

import { formatError } from "../../bot/commandKit.js";
import { getLogger } from "../../kernel/logger.js";
import type { DeployPackage } from "./deployTypes.js";
import { readJsonRecord, str } from "./jsonFile.js";

const log = getLogger("deploy-installer");

/** CD 的「投递箱」：与 `dist/` 同级；机器人扫它、解包、自证、替换。 */
export const INCOMING_DIR = "incoming";

/** 归档目录：**应用成功的包同时当备份**（回滚 = 重新应用上一个包）。 */
export const PACKAGE_ARCHIVE_DIR = "data/packages";

/**
 * `incoming/` 与 `data/packages/` 各只保留最近 3 个包（ADR-0065 的能力边界）。
 *
 * 按「最近落地」排序而不是版本号排序：磁盘上的版本号排序对多段版本号（0.10 vs 0.9）
 * 并不直观，而这两个目录本来就是「最近几次上传」的队列。
 */
export const PACKAGE_KEEP = 3;

interface PendingPackage {
  jsonPath: string;
  /** 落地时间（`incoming/` 的保留策略按它排序）。 */
  at: number;
}

/** 扫 `incoming/deploy-*.json`（只认还没被改名成 `*.failed-*` 的）。 */
export function listPending(incomingDir: string): PendingPackage[] {
  let names: string[];
  try {
    names = readdirSync(incomingDir);
  } catch {
    return [];
  }
  return names
    .filter((name) => /^deploy-.*\.json$/u.test(name))
    .map((name) => {
      const jsonPath = join(incomingDir, name);
      return { jsonPath, at: mtimeOf(jsonPath) };
    })
    .sort((a, b) => a.at - b.at);
}

/** 解析投递标记（`deploy-<版本>.json`）：字段不全 → `undefined`（当坏包处理）。 */
export function readPackageMeta(file: string): DeployPackage | undefined {
  let record: Record<string, unknown> | undefined;
  try {
    record = readJsonRecord(file);
  } catch (error) {
    log.debug("deploy marker unreadable", { file, error: formatError(error) });
  }
  if (!record) {
    return undefined;
  }
  const version = str(record.version);
  const sha256 = str(record.sha256);
  if (version.length === 0 || sha256.length === 0) {
    return undefined;
  }
  return {
    version,
    commit: str(record.commit),
    sha256,
    distFingerprint: str(record.distFingerprint),
    builtAt: str(record.builtAt),
  };
}

/** 归档里某个版本的包路径（`data/packages/deploy-<版本>.tgz`）。 */
export function findArchivedBundle(archiveDir: string, version: string): string | undefined {
  if (version.length === 0) {
    return undefined;
  }
  const direct = join(archiveDir, `deploy-${safeSegment(version)}.tgz`);
  if (existsSync(direct)) {
    return direct;
  }
  // 归档可能被加了时间戳前缀（历史上手工归档过），兜底按包含匹配
  try {
    const hit = readdirSync(archiveDir).find(
      (name) => name.endsWith(`_deploy-${safeSegment(version)}.tgz`) || name === `deploy-${safeSegment(version)}.tgz`,
    );
    return hit !== undefined ? join(archiveDir, hit) : undefined;
  } catch {
    return undefined;
  }
}

/** 把包归档到 `data/packages/`（同名直接覆盖；保留最近 `PACKAGE_KEEP` 个）。 */
export function archiveBundle(
  archive: string,
  meta: DeployPackage,
  archiveDir: string,
): string | undefined {
  try {
    mkdirSync(archiveDir, { recursive: true });
    const target = join(archiveDir, `deploy-${safeSegment(meta.version)}.tgz`);
    copyFileSync(archive, target);
    // 归档的「新旧」按落地时刻算，而不是继承源文件的 mtime（否则保留策略会误删新包）
    const now = new Date();
    try {
      utimesSync(target, now, now);
    } catch {
      // 改不动 mtime 不影响功能
    }
    return target;
  } catch (error) {
    log.warn("package archive failed", { archive, error: formatError(error) });
    return undefined;
  }
}

/** `incoming/` 只留最近 `PACKAGE_KEEP` 个包（含对应的 `.tgz` 与标记 `.json`）。 */
export function trimIncoming(incomingDir: string, keep: number = PACKAGE_KEEP): void {
  const pending = listPending(incomingDir).sort((a, b) => b.at - a.at);
  for (const item of pending.slice(keep)) {
    const version = basename(item.jsonPath).replace(/^deploy-/u, "").replace(/\.json$/u, "");
    rmSync(item.jsonPath, { force: true });
    rmSync(join(incomingDir, `deploy-${version}.tgz`), { force: true });
  }
  // 连带清掉孤儿 `.tgz`（标记被改名 / 删掉了：留它也永远不会被应用）
  // ⚠️ `*.failed-<ts>` 是**留证**，不在清理范围内（真机事故的现场要留着查）。
  let names: string[] = [];
  try {
    names = readdirSync(incomingDir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!name.endsWith(".tgz") || name.includes(".failed-")) {
      continue;
    }
    const version = name.replace(/^deploy-/u, "").replace(/\.tgz$/u, "");
    if (!existsSync(join(incomingDir, `deploy-${version}.json`))) {
      rmSync(join(incomingDir, name), { force: true });
    }
  }
}

/** `data/packages/` 只留最近 `PACKAGE_KEEP` 个包（**回滚靠它，所以不按版本号排**）。 */
export function trimArchive(archiveDir: string, keep: number = PACKAGE_KEEP): void {
  let entries: Array<{ path: string; at: number }>;
  try {
    entries = readdirSync(archiveDir)
      .filter((name) => name.endsWith(".tgz"))
      .map((name) => {
        const path = join(archiveDir, name);
        return { path, at: mtimeOf(path) };
      });
  } catch {
    return;
  }
  for (const entry of entries.sort((a, b) => b.at - a.at).slice(keep)) {
    rmSync(entry.path, { force: true });
  }
}

/**
 * 留证改名：`<文件>` → `<文件>.<标签>-<ts>`；成功返回 `undefined`，失败返回原因。
 *
 * 为什么不直接删：现场要留着查，也可能有人想手工放回去。改名之后 `listPending()`
 * 与 `trimIncoming()` 都不再认它 —— 既不会自己生效，也不会被清理策略顺手删掉。
 */
export function renameAsEvidence(
  file: string,
  tag: "failed" | "cancelled",
  at: number,
): string | undefined {
  try {
    renameSync(file, `${file}.${tag}-${at}`);
    return undefined;
  } catch (error) {
    return formatError(error);
  }
}

/** 目录 / 文件名安全化（版本号来自投递目录，不能让它带路径分隔符）。 */
export function safeSegment(value: string): string {
  return value.replace(/[\\/]/gu, "_").replace(/\.\./gu, "_").trim() || "unknown";
}

function mtimeOf(file: string): number {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}
