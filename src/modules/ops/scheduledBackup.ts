import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, dirname, extname, join } from "node:path";

import type { DatabaseTarget } from "../../kernel/config.js";
import { getLogger } from "../../kernel/logger.js";
import { backupNameFor, vacuumInto } from "./dbBackup.js";

const log = getLogger("scheduled-backup");

/** 定时备份放在库文件旁边的这个子目录里，和 `/migrate` 前的备份、手工备份分开。 */
const BACKUP_DIR = "backups";
/** 文件名里的标记：清理时只认它，人放进来的文件不会被删。 */
const AUTO_SUFFIX = "-auto";

/** 多久看一次「该不该备份了」。真正的间隔是热配置 `dbBackupIntervalHours`。 */
export const BACKUP_CHECK_INTERVAL_MS = 10 * 60_000;

export interface ScheduledBackupFile {
  path: string;
  createdAt: Date;
  sizeBytes: number;
}

export interface ScheduledBackupOptions {
  target: DatabaseTarget;
  /** 两次备份的间隔（小时）；`0` = 关闭。 */
  intervalHours: () => number;
  /** 保留最近几份。 */
  keep: () => number;
  clock?: () => Date;
}

/**
 * SQLite 定时备份（ADR-0083）。
 *
 * - 是否到期看**磁盘上最新一份**的时间，不看进程启动时间：频繁重启不会多备，也不会一直不备；
 * - 只用 `VACUUM INTO`，失败就抛出、不退回文件拷贝：不一致的副本会把好的旧备份挤掉；
 * - 先写 `.partial` 再改名：中途被杀不会留下看起来正常的半份备份；
 * - 只在新备份成功之后才清理旧的，失败时旧备份一份都不动。
 */
export class ScheduledBackupService {
  private readonly clock: () => Date;

  public constructor(private readonly options: ScheduledBackupOptions) {
    this.clock = options.clock ?? (() => new Date());
  }

  /** 只有 SQLite 由机器人备份；PostgreSQL 用 `pg_dump`，见 OPERATIONS。 */
  public enabled(): boolean {
    return (
      this.options.target.driver === "sqlite" && this.options.intervalHours() > 0
    );
  }

  /** 到期就备份一次；返回新备份的路径，没到期返回 `undefined`。 */
  public async runOnce(): Promise<string | undefined> {
    const { target } = this.options;
    if (target.driver !== "sqlite" || !this.enabled()) {
      return undefined;
    }
    const now = this.clock();
    // 时钟回拨过时，「未来」的备份不能算数，否则会一直等到那个时刻
    const latest = listScheduledBackups(target.path).find(
      (file) => file.createdAt.getTime() <= now.getTime(),
    );
    const intervalMs = this.options.intervalHours() * 3_600_000;
    if (latest && now.getTime() - latest.createdAt.getTime() < intervalMs) {
      return undefined;
    }
    const path = await this.backup(target.path, now);
    this.prune(target.path, path);
    return path;
  }

  private async backup(source: string, now: Date): Promise<string> {
    if (!existsSync(source)) {
      throw new Error(`数据库文件不存在：${source}`);
    }
    const directory = scheduledBackupDir(source);
    // 备份里有完整的用户数据：只给运行机器人的账号读
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const ext = extname(source);
    const autoName = `${basename(source, ext)}${AUTO_SUFFIX}`;
    const path = join(directory, backupNameFor(`${autoName}${ext}`, now));
    const partial = join(directory, `${autoName}.partial`);
    rmSync(partial, { force: true });
    const result = await vacuumInto(source, partial);
    if (!result.ok) {
      rmSync(partial, { force: true });
      throw new Error(`定时备份失败：${result.detail}`);
    }
    chmodSync(partial, 0o600);
    renameSync(partial, path);
    log.info("scheduled database backup done", {
      path,
      sizeBytes: statSync(path).size,
    });
    return path;
  }

  /** 只留最近 N 份；刚写好的这份无论如何都留着。 */
  private prune(source: string, justWritten: string): void {
    const keep = Math.max(1, this.options.keep());
    for (const file of listScheduledBackups(source).slice(keep)) {
      if (file.path !== justWritten) {
        rmSync(file.path, { force: true });
        log.info("old scheduled backup removed", { path: file.path });
      }
    }
  }
}

export function scheduledBackupDir(databasePath: string): string {
  return join(dirname(databasePath), BACKUP_DIR);
}

/** 现有的定时备份，新的在前。目录还没建时返回空。 */
export function listScheduledBackups(
  databasePath: string,
): ScheduledBackupFile[] {
  const directory = scheduledBackupDir(databasePath);
  if (!existsSync(directory)) {
    return [];
  }
  const ext = extname(databasePath);
  const prefix = `${basename(databasePath, ext)}${AUTO_SUFFIX}_`;
  return readdirSync(directory)
    .flatMap((name): ScheduledBackupFile[] => {
      if (!name.startsWith(prefix) || !name.endsWith(ext)) {
        return [];
      }
      const createdAt = parseStamp(
        name.slice(prefix.length, name.length - ext.length),
      );
      const path = join(directory, name);
      return createdAt
        ? [{ path, createdAt, sizeBytes: statSync(path).size }]
        : [];
    })
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** 解析 `backupNameFor` 写的 `YYYYMMDD_HHMMSS`（服务器本地时间）。 */
function parseStamp(stamp: string): Date | undefined {
  const match = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})$/u.exec(stamp);
  if (!match) {
    return undefined;
  }
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number) as [
    number, number, number, number, number, number,
  ];
  return new Date(year, month - 1, day, hour, minute, second);
}
