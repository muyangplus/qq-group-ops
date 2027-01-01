import {
  distFingerprint,
  formatBytes,
  formatUptime,
  onDiskVersion,
  processStartedAt,
  runningBuildInfo,
  runningVersionOf,
} from "../../kernel/buildInfo.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import type { OpsContext } from "./context.js";
import type { DiagnosticsDeps } from "./diagnostics.js";
import { readRollbackNotice } from "./distSnapshot.js";
import { moduleStatusLines } from "./healthCommands.js";
import { listScheduledBackups } from "./scheduledBackup.js";
import { readRestartFailure } from "./restartNotice.js";
import { describeStopUntil } from "./stop.js";

type DiagnosticsSettings = DiagnosticsDeps["settings"];

/** 群状态卡底部那行精简进程信息（细节进 `/status proc`）。 */
export function processSummaryLine(): string {
  const parts = [
    // 用**启动时固化**的运行版本，不用现读磁盘的版本：部署替换 `dist/` 之后两者会不一样
    // （真机反馈「版本上下不一致」），而那行说的是「这个进程跑的是哪一版」。
    `v${runningVersionOf()}`,
    `已运行 ${formatUptime(process.uptime() * 1000)}`,
    `内存 ${formatBytes(process.memoryUsage().rss)}`,
  ];
  return `**进程**：${parts.join(" · ")}`;
}

/**
 * 进程全套详情（`/status proc` 正文）。
 *
 * **三个版本来源分开写清楚**（真机反馈「版本上下不一致」）：
 *   ① 运行版本 = 本进程启动时固化的那份（「现在跑的是哪份代码」）；
 *   ② 磁盘版本 = 现读 `dist/build-info.json`（「磁盘上是哪份」，替换后重启才生效）；
 *   ③ 部署记账 = 安装器 `deploy-state`（「上次应用过哪个包」，与运行版本可能不一致：
 *      应用了还没重启 / 新版本没起来被助手回滚了）。
 */
export function processDetailLines(ctx: OpsContext): string[] {
  const base = [...processLines(ctx), ...silenceLines(ctx), ...buildLines()];
  const diagnostics = ctx.diagnostics;
  if (!diagnostics) {
    return [
      ...base,
      "**运行配置**：（诊断依赖不可用，仅显示进程自身信息）",
      "",
      ...moduleStatusLines(ctx.health, undefined),
    ];
  }
  return [
    ...base,
    ...deployRecordLines(ctx),
    ...lastFailureLines(),
    ...configLines(ctx, diagnostics),
    // 哪些模块降级了、哪些迁移步骤失败了
    "",
    ...moduleStatusLines(ctx.health, diagnostics.migration),
  ];
}

function processLines(ctx: OpsContext): string[] {
  const mem = process.memoryUsage();
  return [
    `**运行版本**：v${runningVersionOf()}（当前进程启动时固化）· 已运行 ${formatUptime(process.uptime() * 1000)}`,
    `**启动时间**：${formatDisplayTime(processStartedAt())}`,
    `**运行环境**：Node ${process.version} · ${process.platform}/${process.arch} · 进程号 ${process.pid}`,
    `**内存占用**：${formatBytes(mem.rss)}（堆 ${formatBytes(
      mem.heapUsed,
    )} / ${formatBytes(mem.heapTotal)}）`,
    `**待审批申请**：${ctx.joinAudit.pendingCount()} 条`,
  ];
}

/** 静默中只有超管的消息会被处理（ADR-0070）—— 这是排查「机器人怎么不理人」的第一线索。 */
function silenceLines(ctx: OpsContext): string[] {
  if (ctx.stop?.silenced() !== true) {
    return [];
  }
  const state = ctx.stop.current();
  return [
    `**停机 / 静默**：静默中（到 ${state ? describeStopUntil(state) : "未知"}）—— **非超管的消息一律不处理**，\`/start\` 恢复`,
  ];
}

/** 构建自证（ADR-0065）：跑的是哪份产物（指纹）、哪次构建（commit），以及和磁盘上那份是否一致。 */
function buildLines(): string[] {
  const buildInfo = runningBuildInfo();
  const diskVersion = onDiskVersion();
  if (!buildInfo) {
    return [
      `**构建自证**：（没有 \`dist/build-info.json\`：源码运行或旧部署包）`,
      `**磁盘产物**：v${diskVersion}`,
    ];
  }
  const diskFingerprint = distFingerprint();
  const commit = buildInfo.commit.length > 0 ? ` · commit ${buildInfo.commit}` : "";
  const builtAt =
    buildInfo.builtAt.length > 0
      ? ` · 构建于 ${formatDisplayTime(new Date(buildInfo.builtAt))}`
      : "";
  return [
    `**构建自证**：指纹 ${buildInfo.distFingerprint ?? "unknown"}${commit}${builtAt}`,
    `**磁盘产物**：v${diskVersion} · ${
      diskFingerprint === undefined
        ? "无法读取 dist/ 指纹（源码运行？）"
        : diskFingerprint === buildInfo.distFingerprint
          ? "指纹与运行中的一致"
          : "指纹与运行中的**不一致**（磁盘已被新版本替换，重启后才生效）"
    }`,
  ];
}

/**
 * 部署记账（ADR-0065）：安装器记的「上次应用过哪个包」。它与**运行版本**不一致
 * 本身就是最重要的运维信息（应用了没重启 / 新版本没起来被回滚），所以显式写出来。
 */
function deployRecordLines(ctx: OpsContext): string[] {
  const runningVersion = runningVersionOf();
  const applied = ctx.install?.appliedVersion() ?? "";
  const target = ctx.install?.rollbackTarget();
  const lines: string[] = [];
  if (applied.length > 0 || target) {
    lines.push(
      `**部署记录**：${applied.length > 0 ? `上次应用的包 v${applied}` : "无部署记录"}${
        target ? ` · 可回滚到 v${target.version}（包在 \`data/packages/\`）` : ""
      }`,
    );
  }
  if (applied.length > 0 && applied !== runningVersion) {
    lines.push(
      `⚠️ **部署记录与运行版本不一致**：运行版本为 v${runningVersion}，部署记录为 v${applied}，常见原因：` +
        `① 部署包已应用但**尚未重启**；② 新版本**启动失败，已自动回滚**（见下一行与 \`data/restart-failed.json\`）。`,
    );
  }
  return lines;
}

/**
 * 助手回滚过 / 重启失败过的话，把「什么时候、为什么」直接摊在卡上 ——
 * 这就是「记账与运行版本不一致」的答案（回滚回执读后即删，留证看 restart-failed）。
 */
function lastFailureLines(): string[] {
  const rollback = readRollbackNotice();
  if (rollback) {
    return [
      `**最近一次回滚**：${formatDisplayTime(new Date(rollback.at))} —— ${rollback.reason}${describeRollbackCheck(rollback.check)}`,
    ];
  }
  const failure = readRestartFailure();
  if (failure?.reason === undefined || failure.reason.length === 0) {
    return [];
  }
  // **带上时间**：`data/restart-failed.json` 是留证文件、不会被自动删，不带时间会让
  // 两周前的一次失败看起来像刚发生的（真机上就差点被误读）。
  const at =
    typeof failure.at === "string" && failure.at.length > 0
      ? `${formatDisplayTime(new Date(failure.at))} —— `
      : "";
  return [
    `**最近一次重启失败**：${at}${failure.reason}（详见 \`data/restart-failed.json\`）`,
  ];
}

/** 回滚回执里的自检结果（`RollbackNotice.check`）抽成半句话；没有就留空。 */
function describeRollbackCheck(check: unknown): string {
  if (typeof check !== "object" || check === null) {
    return "";
  }
  const record = check as Record<string, unknown>;
  if (typeof record.error === "string" && record.error.length > 0) {
    return `；自检错误：${record.error}`;
  }
  const issues = Array.isArray(record.migrationIssues)
    ? record.migrationIssues.length
    : 0;
  const degraded = Array.isArray(record.degraded) ? record.degraded.length : 0;
  const parts: string[] = [];
  if (issues > 0) {
    parts.push(`迁移问题 ${issues} 条`);
  }
  if (degraded > 0) {
    parts.push(`降级模块 ${degraded} 个`);
  }
  return parts.length > 0
    ? `；自检结果：${parts.join(" · ")}（详见 \`data/rollback-notice.json\`）`
    : "";
}

function configLines(ctx: OpsContext, diagnostics: DiagnosticsDeps): string[] {
  const { settings, writeQueue: queue } = diagnostics;
  // 保留期 / 时区 / 首次菜单都是**热改项**（ADR-0066）：显示**生效值**而不是内置默认，
  // 否则 `/config` 改过之后这里会自相矛盾。
  const hot = <
    K extends
      | "rawMessageRetentionDays"
      | "auditLogRetentionDays"
      | "displayTimezone"
      | "menuFirstPush",
  >(
    key: K,
  ) => ctx.platform?.get(key) ?? settings[key];
  const notify = ctx.notifications?.stats();
  const queueError = queue.lastError ? ` · 最近错误：${queue.lastError}` : "";
  const rawRetention = retentionLabel(hot("rawMessageRetentionDays"), "不保存");
  const auditRetention = retentionLabel(hot("auditLogRetentionDays"), "不清理");
  return [
    `**运行模式**：${runtimeModeLabel(settings)}`,
    `**数据库**：${databaseLabel(settings)}`,
    `**定时备份**：${backupLabel(ctx, settings)}`,
    `**待写数据库**：${queue.pending} 条待写 · ${queue.failures} 条失败${queueError}`,
    `**通知订阅**：${
      notify
        ? `${notify.subscribers} 人 · 投递记录 ${notify.deliveries} 条`
        : "未启用"
    }`,
    `**日志与保留**：日志 ${settings.logLevel} · 时区 ${hot(
      "displayTimezone",
    )} · 原文 ${rawRetention} · 审计 ${auditRetention}`,
    `**管理员**：${settings.adminUserIds.length} 人 · 首次菜单 ${hot("menuFirstPush")}`,
  ];
}

/** 数据库目标的展示写法（postgres 只显示 host/db，**不打印 URL 里的口令**）。 */
function databaseLabel({ databaseTarget: target }: DiagnosticsSettings): string {
  if (target.driver === "memory") {
    return "memory（不落盘）";
  }
  if (target.driver === "sqlite") {
    return `sqlite · ${target.path}`;
  }
  try {
    const url = new URL(target.url);
    return `postgres · ${url.hostname}${url.pathname}（口令已隐藏）`;
  } catch {
    return "postgres（URL 解析失败，已隐藏）";
  }
}

/** 最近一份定时备份；该备没备（超过两个间隔）时标出来，免得备份悄悄停了没人知道。 */
function backupLabel(ctx: OpsContext, settings: DiagnosticsSettings): string {
  const target = settings.databaseTarget;
  if (target.driver !== "sqlite") {
    return target.driver === "postgres"
      ? "不由机器人备份，请用 pg_dump"
      : "内存模式，没有可备份的文件";
  }
  const hours =
    ctx.platform?.get("dbBackupIntervalHours") ?? settings.dbBackupIntervalHours;
  const files = listScheduledBackups(target.path);
  const latest = files[0];
  const summary = latest
    ? `最近一份 ${formatDisplayTime(latest.createdAt)}（${formatBytes(latest.sizeBytes)}）· 共 ${files.length} 份`
    : "暂无备份";
  if (hours <= 0) {
    return `已关闭 · ${summary}`;
  }
  const overdue =
    latest !== undefined &&
    Date.now() - latest.createdAt.getTime() > hours * 2 * 3_600_000;
  return `每 ${hours} 小时 · ${summary}${overdue ? " · ⚠️ 已超期，请查日志里的 `db-backup`" : ""}`;
}

/** 运行模式：与 `runtime.mode` 同一判据（有凭据 = official）。 */
function runtimeModeLabel(settings: DiagnosticsSettings): string {
  const mode =
    settings.qqBotAppId.length > 0 && settings.qqBotClientSecret.length > 0
      ? "official"
      : "fake";
  return `${mode} · 事件通道 ${settings.eventMode}`;
}

/** 保留天数的中文写法：`-1` = 永久保留；`0` = 关闭（各字段语义不同，用 zeroLabel 区分）。 */
function retentionLabel(days: number, zeroLabel: string): string {
  if (days < 0) {
    return "永久保留";
  }
  return days === 0 ? zeroLabel : `${days} 天`;
}
