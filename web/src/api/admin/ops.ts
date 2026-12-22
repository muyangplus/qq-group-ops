import type { AdminApiEntityRef } from "@/api/admin/shared";
import { api } from "@/api/client";

/** 运维面（平台超管 240）：运行状态、周期任务、模块健康、部署回滚、登录令牌。 */

export interface AdminApiStatus {
  version: string;
  uptimeMs: number;
  database: string;
  migrationIssues: number;
  activeTokens: number;
  sessions: number;
}

/** 周期任务监测里的一个任务（`/api/tasks`）。 */
export interface AdminApiTaskItem {
  name: string;
  /** 自己的工作间隔（毫秒）；`0` = 每轮都跑。 */
  minIntervalMs: number;
  /** 启动时那一次是否也跑。 */
  runOnStart: boolean;
  /** 依赖模块是否可用；`false` = 这一轮会被整轮跳过（降级闸门）。 */
  enabled: boolean;
  /** 上次执行时刻（ISO）；从没跑过缺省。 */
  lastRunAt?: string;
  /** 下次最早可能执行的时刻（ISO）；调度器停着时缺省。 */
  nextRunAt?: string;
}

export interface AdminApiTasksView {
  /** 统一扫描周期（毫秒）；`0` = 所有周期任务都停着。 */
  intervalMs: number;
  started: boolean;
  tasks: AdminApiTaskItem[];
  /** 待生效的部署（发现新版本、宽限期内）。 */
  deploy?: {
    targetVersion: string;
    currentVersion: string;
    detectedAt: string;
    deadlineAt: string;
  };
}

/** 运维只读（`/api/health`）。 */
export interface AdminApiHealthView {
  process: {
    runningVersion: string;
    diskVersion: string;
    uptimeMs: number;
    startedAt: string;
    pid: number;
    node: string;
    platform: string;
    arch: string;
    rss: number;
    heapUsed: number;
    heapTotal: number;
    mode: string;
  };
  database: {
    driver: string;
    migrationIssues: Array<{ step: string; error: string }>;
  };
  queue: { pending: number; failures: number; lastError?: string };
  notify: { subscribers: number; deliveries: number };
  modules: Array<{ key: string; label: string; state: string; error?: string }>;
  restart: {
    failure?: { reason: string; at?: string; code?: number };
    rollback?: { reason: string; at: string };
    brokenBuild: boolean;
  };
  /**
   * 部署状态（ADR-0065）：当前生效版本 + 可回滚版本。
   *
   * 没装配安装器 / 没有上一个包时不带这个字段（页面据此隐藏「回滚到上一版本」按钮）。
   */
  deploy?: AdminApiDeployState;
}

/** 部署状态（`/api/health` 的 `deploy`）：`rollbackVersion` 就是「回滚到上一版本」的目标。 */
export interface AdminApiDeployState {
  /** 当前生效的版本（`data/deploy-state.json` 的 `appliedVersion`）。 */
  appliedVersion: string;
  /** 可回滚到的版本；没有就不带这个字段。 */
  rollbackVersion?: string;
}

/** 回滚回执：`vX → vY` + 人话结果（与机器人 `/status proc` 回执同一份口径）。 */
export interface AdminApiDeployRollbackResult {
  ok: boolean;
  fromVersion: string;
  toVersion: string;
  message: string;
}

/** 降级模块「重试加载」的结果（运维写，平台超管 240）。 */
export interface AdminApiModuleRetryResult {
  module: { key: string; label: string; state: string; error?: string };
  /** 重试后是否恢复（`state === "ready"`）；仍失败时原因在 `module.error` 与 `message`。 */
  recovered: boolean;
  message: string;
}

/** 一枚「未用登录令牌」按成员聚合后的一行（`GET /api/tokens`，平台超管 240）。 */
export interface AdminApiTokenItem {
  userId: string;
  /** 展示口径：QQ号 → 短码 → 截断后的 openid（完整 openid 走「详情」）。 */
  user: AdminApiEntityRef;
  /** 该成员手上还有几张**未用且未过期**的登录令牌。 */
  count: number;
  /** 最早一张的签发时间（ISO）。 */
  createdAt: string;
  /** 最晚一张的到期时间（ISO）。 */
  expiresAt: string;
}

export interface AdminApiTokensView {
  /** 未用且未过期的登录令牌总数（与 `/api/status` 的 `activeTokens` 同口径）。 */
  total: number;
  items: AdminApiTokenItem[];
  /** `.env`（`ADMIN_API_TOKENS`）里的机器令牌：只报 scope 与到期，**不回传密钥**。 */
  machine: Array<{ scopes: string[]; expiresAt?: string }>;
}

/** 吊销未用登录令牌的结果。 */
export interface AdminApiTokenRevokeResult {
  userId: string;
  user: AdminApiEntityRef;
  /** 作废了几张（0 = 本来就没有未用的登录令牌）。 */
  revoked: number;
  message: string;
}

export const opsApi = {
  status: (): Promise<AdminApiStatus> => api.get<AdminApiStatus>("/api/status"),

  /** 周期任务监测（平台超管 240）。 */
  tasks: (): Promise<AdminApiTasksView> =>
    api.get<AdminApiTasksView>("/api/tasks"),

  /** 运维只读（平台超管 240）：进程细节 / 模块健康 / 写队列 / 恢复现场。 */
  health: (): Promise<AdminApiHealthView> =>
    api.get<AdminApiHealthView>("/api/health"),

  /**
   * 重试加载一个降级模块（平台超管 240；幂等）：与机器人 `/status proc` 的「重试加载」
   * 是同一个领域入口，只重跑该模块的 `load()`，不动数据、不重启进程。
   */
  retryModule: (
    key: string,
  ): Promise<{ ok: boolean; result: AdminApiModuleRetryResult }> =>
    api.post<{ ok: boolean; result: AdminApiModuleRetryResult }>(
      `/api/health/modules/${encodeURIComponent(key)}/retry`,
    ),

  /**
   * 回滚到上一个版本（ADR-0065；平台超管 240）。
   *
   * 与机器人 `/status proc` 卡片上的「回滚上一版」是**同一个安装器**：
   * 重新应用 `data/packages/` 里的上一个包（指纹自证 → 整目录替换 → 重启）。
   * 「没得回滚」不是 HTTP 错误，靠 `result.ok === false` + 原话表达。
   */
  rollbackDeploy: (): Promise<{ ok: boolean; result: AdminApiDeployRollbackResult }> =>
    api.post<{ ok: boolean; result: AdminApiDeployRollbackResult }>(
      "/api/deploy/rollback",
    ),

  /**
   * 登录令牌只读（平台超管 240）：谁手上还有**未用**的登录链接（按成员聚合，不含任何哈希）。
   *
   * 机器令牌（`.env`）也在同一份响应里，但只报把数与 scope、不回传密钥。
   */
  tokens: (): Promise<AdminApiTokensView> =>
    api.get<AdminApiTokensView>("/api/tokens"),

  /**
   * 立刻作废某成员手上**全部未用**的登录令牌（平台超管 240）。
   *
   * 用途：`/admin login` 的链接发错了人，不必等 TTL；**已建立的会话不受影响**。
   */
  revokeTokens: (
    user: string,
  ): Promise<{ ok: boolean; result: AdminApiTokenRevokeResult }> =>
    api.post<{ ok: boolean; result: AdminApiTokenRevokeResult }>(
      "/api/tokens/revoke",
      { user },
    ),
};
