import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  ScheduledBackupService,
  listScheduledBackups,
  scheduledBackupDir,
} from "../src/modules/ops/scheduledBackup.js";

const HOUR = 3_600_000;

describe("ScheduledBackupService（ADR-0083）", () => {
  let dir: string;
  let source: string;
  let now: Date;
  let hours: number;
  let keep: number;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "qqops-auto-backup-"));
    source = join(dir, "bot.db");
    const db = new DatabaseSync(source);
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, note TEXT)");
    db.exec("INSERT INTO t (note) VALUES ('hello')");
    db.close();
    now = new Date(2026, 11, 22, 3, 0, 0);
    hours = 24;
    keep = 3;
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const service = (): ScheduledBackupService =>
    new ScheduledBackupService({
      target: { driver: "sqlite", path: source },
      intervalHours: () => hours,
      keep: () => keep,
      clock: () => now,
    });
  const advance = (ms: number): void => {
    now = new Date(now.getTime() + ms);
  };
  const names = (): string[] => readdirSync(scheduledBackupDir(source)).sort();

  it("第一次就备份，热数据库中没落盘的提交也在里面；恢复后数据完整", async () => {
    const live = new DatabaseSync(source);
    live.exec("PRAGMA wal_autocheckpoint = 0");
    live.exec("INSERT INTO t (note) VALUES ('in wal')");
    const path = await service().runOnce();
    live.close();

    expect(names()).toEqual(["bot-auto_20261222_030000.db"]);
    expect(statSync(path!).mode & 0o777).toBe(0o600);

    // 按 OPERATIONS 的步骤恢复：删 -wal / -shm，放回快照
    writeFileSync(source, "corrupted");
    rmSync(`${source}-wal`, { force: true });
    rmSync(`${source}-shm`, { force: true });
    copyFileSync(path!, source);
    const restored = new DatabaseSync(source);
    expect(restored.prepare("PRAGMA integrity_check").get()).toEqual({
      integrity_check: "ok",
    });
    expect(restored.prepare("SELECT note FROM t ORDER BY id").all()).toEqual([
      { note: "hello" },
      { note: "in wal" },
    ]);
    restored.close();
  });

  it("没到间隔不重复备，重启（新实例）也不会多备", async () => {
    await service().runOnce();
    advance(23 * HOUR);
    expect(await service().runOnce()).toBeUndefined();
    advance(HOUR);
    expect(await service().runOnce()).toBeDefined();
    expect(names()).toHaveLength(2);
  });

  it("只留最近几份，不碰人放进来的文件和别的库", async () => {
    await service().runOnce();
    const mine = join(scheduledBackupDir(source), "bot_20200101_000000.db");
    const other = join(scheduledBackupDir(source), "bot-auto_notes.db");
    writeFileSync(mine, "x");
    writeFileSync(other, "x");
    for (let day = 0; day < 4; day += 1) {
      advance(24 * HOUR);
      await service().runOnce();
    }
    expect(listScheduledBackups(source).map((f) => basename(f.path))).toEqual([
      "bot-auto_20261226_030000.db",
      "bot-auto_20261225_030000.db",
      "bot-auto_20261224_030000.db",
    ]);
    expect(existsSync(mine)).toBe(true);
    expect(existsSync(other)).toBe(true);
  });

  it("备份失败时抛错，旧备份一份不少，也不留半份文件", async () => {
    keep = 1;
    const good = await service().runOnce();
    advance(24 * HOUR);
    writeFileSync(source, "这不是数据库".repeat(200));
    await expect(service().runOnce()).rejects.toThrow("定时备份失败");
    expect(names()).toEqual([basename(good!)]);
  });

  it("时钟回拨后照常备份，且新的这份不会被清除", async () => {
    keep = 1;
    advance(48 * HOUR);
    await service().runOnce();
    advance(-48 * HOUR);
    const path = await service().runOnce();
    expect(existsSync(path!)).toBe(true);
    advance(HOUR);
    expect(await service().runOnce()).toBeUndefined();
  });

  it("间隔设 0 或不是 SQLite 时不启用", async () => {
    hours = 0;
    expect(service().enabled()).toBe(false);
    expect(await service().runOnce()).toBeUndefined();
    const memory = new ScheduledBackupService({
      target: { driver: "memory" },
      intervalHours: () => 24,
      keep: () => 7,
    });
    expect(memory.enabled()).toBe(false);
    expect(existsSync(scheduledBackupDir(source))).toBe(false);
  });
});
