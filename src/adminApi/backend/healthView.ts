import { existsSync } from "node:fs";

import {
  onDiskVersion,
  processStartedAt,
  runningBuildInfo,
  runningCommit,
  runningVersionOf,
} from "../../kernel/buildInfo.js";
import type { InstallerControl } from "../../modules/ops/deployInstaller.js";
import {
  DIST_BROKEN_DIR,
  readRollbackNotice,
} from "../../modules/ops/distSnapshot.js";
import { readRestartFailure } from "../../modules/ops/restartNotice.js";
import type { AdminApiDeployState, AdminApiHealthView } from "../contract/index.js";
import type { AdminApiBackendDeps } from "./types.js";

/**
 * 运维只读视图：进程细节 + 模块健康 + 写队列 + 迁移问题 + 恢复现场 + 部署状态。
 */
export function healthViewOf(deps: AdminApiBackendDeps): AdminApiHealthView {
  const queue = deps.writeQueue;
  const notify = deps.notifications?.stats();
  return {
    process: processViewOf(deps.mode),
    database: {
      driver: deps.database ?? "unknown",
      migrationIssues: (deps.migration?.issues ?? []).map((issue) => ({
        step: String(issue.step),
        error: String(issue.error),
      })),
    },
    queue: {
      pending: queue?.pending ?? 0,
      failures: queue?.failures ?? 0,
      ...(queue?.lastError !== undefined
        ? { lastError: queue.lastError }
        : {}),
    },
    notify: {
      subscribers: notify?.subscribers ?? 0,
      deliveries: notify?.deliveries ?? 0,
    },
    modules: (deps.health?.()?.list() ?? []).map((status) => ({
      key: status.key,
      label: status.label,
      state: status.state,
      ...(status.error !== undefined ? { error: status.error } : {}),
    })),
    restart: restartViewOf(),
    // 部署状态（ADR-0065）：当前生效版本 + 可回滚版本 → 后台「状态」页的回滚按钮
    ...(deps.installer !== undefined
      ? { deploy: deployStateOf(deps.installer) }
      : {}),
  };
}

function processViewOf(mode: string | undefined): AdminApiHealthView["process"] {
  const memory = process.memoryUsage();
  // 构建自证（ADR-0065）：与启动日志、`/status proc`、`/healthz` 同一份（启动时固化）
  const buildInfo = runningBuildInfo();
  const commit = runningCommit();
  return {
    runningVersion: runningVersionOf(),
    diskVersion: onDiskVersion(),
    ...(buildInfo?.distFingerprint !== undefined
      ? { distFingerprint: buildInfo.distFingerprint }
      : {}),
    ...(commit !== undefined ? { buildInfoCommit: commit } : {}),
    uptimeMs: Math.round(process.uptime() * 1000),
    startedAt: processStartedAt().toISOString(),
    pid: process.pid,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    rss: memory.rss,
    heapUsed: memory.heapUsed,
    heapTotal: memory.heapTotal,
    mode: mode ?? "unknown",
  };
}

/** 恢复现场：最近一次重启失败 / 回滚留下的证据（文件在就报）。 */
function restartViewOf(): AdminApiHealthView["restart"] {
  const failure = readRestartFailure();
  const rollback = readRollbackNotice();
  return {
    ...(failure !== undefined
      ? {
          failure: {
            reason: failure.reason ?? "未知原因",
            ...(failure.at !== undefined ? { at: failure.at } : {}),
            ...(typeof failure.code === "number"
              ? { code: failure.code }
              : {}),
          },
        }
      : {}),
    ...(rollback !== undefined
      ? {
          rollback: {
            reason: String(rollback.reason),
            at: String(rollback.at),
          },
        }
      : {}),
    brokenBuild: existsSync(DIST_BROKEN_DIR),
  };
}

/**
 * 部署状态视图（ADR-0065）：当前生效版本 + 可回滚版本。
 *
 * 两者都来自包安装器（`data/deploy-state.json` + `data/packages/` 的实况）；
 * 没有状态文件时 `appliedVersion` 是空串（界面据此隐藏回滚按钮）。
 */
function deployStateOf(installer: InstallerControl): AdminApiDeployState {
  const target = installer.rollbackTarget();
  return {
    appliedVersion: installer.appliedVersion(),
    ...(target !== undefined ? { rollbackVersion: target.version } : {}),
  };
}
