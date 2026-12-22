import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { gunzipSync } from "node:zlib";

import { formatError } from "../../bot/commandKit.js";
import { readBuildInfo, type BuildInfo } from "../../kernel/buildInfo.js";
import { getLogger } from "../../kernel/logger.js";

const log = getLogger("deploy-installer");

/** 解包工作目录（`data/incoming/<版本>/`；`data/` 永远不进替换面）。 */
export const PACKAGE_UNPACK_DIR = "data/incoming";

/**
 * 极简 `.tar.gz` 解包（只读，够用即可）。
 *
 * 为什么自己解而不用系统 `tar`：产物包是 gzip + POSIX tar，格式极稳，而「解包」这一步
 * 必须在**任何**部署环境里都能跑（Windows 开发机、精简 Linux 容器不一定有 `tar`）。
 * 支持 ustar / GNU / pax 的普通文件与目录、GNU `L`（长名）与 pax `x` 扩展头；
 * **绝不写出目标目录之外**（`..` 与绝对路径一律拒绝）。
 */
export function extractTarGz(archive: Buffer, targetDir: string): void {
  const tar = gunzipSync(archive);
  const root = resolve(targetDir);
  let offset = 0;
  let pendingLongName: string | undefined;
  let pendingPaxPath: string | undefined;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    offset += 512;
    if (header.every((byte) => byte === 0)) {
      return;
    }
    const name = readCString(header, 0, 100);
    const size = parseTarNumber(header, 124, 12);
    const typeFlag = String.fromCharCode(header[156] ?? 48);
    const prefix = readCString(header, 345, 155);
    const body = tar.subarray(offset, offset + size);
    offset += Math.ceil(size / 512) * 512;

    if (typeFlag === "L") {
      pendingLongName = readCString(body, 0, body.length);
      continue;
    }
    if (typeFlag === "x" || typeFlag === "g") {
      pendingPaxPath = paxPath(body) ?? pendingPaxPath;
      continue;
    }

    const full = pendingPaxPath ?? pendingLongName ?? (prefix.length > 0 ? `${prefix}/${name}` : name);
    pendingPaxPath = undefined;
    pendingLongName = undefined;
    if (full.length === 0) {
      continue;
    }
    const destination = safeJoin(root, full);
    if (typeFlag === "5" || full.endsWith("/")) {
      mkdirSync(destination, { recursive: true });
      continue;
    }
    if (typeFlag !== "0" && typeFlag !== "7" && typeFlag !== "\0") {
      // 符号链接 / 设备节点等一律忽略：产物包里不该有它们
      log.warn("tar entry skipped (unsupported type)", { name: full, typeFlag });
      continue;
    }
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, body);
  }
}

/** 路径拼到目标目录里，并保证没有逃出去（防 tar 路径穿越）。 */
function safeJoin(root: string, name: string): string {
  const normalized = name.replace(/\\/gu, "/").replace(/^\/+/u, "");
  const destination = resolve(root, normalized);
  if (destination !== root && !destination.startsWith(`${root}${sep}`)) {
    throw new Error(`tar entry escapes target dir: ${name}`);
  }
  return destination;
}

function readCString(buffer: Buffer, start: number, length: number): string {
  const slice = buffer.subarray(start, start + length);
  const end = slice.indexOf(0);
  const content = end >= 0 ? slice.subarray(0, end) : slice;
  return content.toString("utf8").trim();
}

/** tar 数字字段：八进制（含结尾空格 / NUL），也接受 GNU 的 base-256。 */
function parseTarNumber(header: Buffer, start: number, length: number): number {
  const slice = header.subarray(start, start + length);
  if ((slice[0] ?? 0) & 0x80) {
    let value = 0;
    for (const byte of slice) {
      value = value * 256 + byte;
    }
    return value;
  }
  const text = slice.toString("utf8").replace(/\0/gu, "").trim();
  const value = Number.parseInt(text.length > 0 ? text : "0", 8);
  return Number.isFinite(value) ? value : 0;
}

/** 从 pax（`x`）扩展头里取 `path=` 字段。 */
function paxPath(body: Buffer): string | undefined {
  const text = body.toString("utf8");
  for (const line of text.split("\n")) {
    const match = /^\d+ path=(.*)$/u.exec(line);
    if (match?.[1] !== undefined && match[1].length > 0) {
      return match[1];
    }
  }
  return undefined;
}

/** 把产物包解到一个**清空过的**目录里。 */
export function unpackInto(archive: string, targetDir: string): void {
  rmSync(targetDir, { recursive: true, force: true });
  mkdirSync(targetDir, { recursive: true });
  extractTarGz(readFileSync(archive), targetDir);
}

/**
 * 读归档包内的 `build-info.json`（回滚路径用：归档里没有投递标记 `.json`）。
 *
 * 只做**只读**解析：解到临时目录 → 读 → 立刻删掉，不碰现役产物。
 */
export function readArchivedBuildInfo(
  archive: string,
  tmpDir: string,
): BuildInfo | undefined {
  try {
    rmSync(tmpDir, { recursive: true, force: true });
    mkdirSync(tmpDir, { recursive: true });
    extractTarGz(readFileSync(archive), tmpDir);
    return readBuildInfo(join(tmpDir, "dist"));
  } catch (error) {
    log.debug("archived build-info unreadable", { archive, error: formatError(error) });
    return undefined;
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

/** 文件 sha256（读不到回 `undefined`）。 */
export function sha256OfFile(file: string): string | undefined {
  try {
    return createHash("sha256").update(readFileSync(file)).digest("hex");
  } catch (error) {
    log.debug("sha256 unavailable", { file, error: formatError(error) });
    return undefined;
  }
}
