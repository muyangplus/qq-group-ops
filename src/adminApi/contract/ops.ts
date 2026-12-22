/** 周期任务监测里的一个任务（`/api/tasks`）。 */
export interface AdminApiTaskItem {
  name: string;
  /** 自己的工作间隔（毫秒）；`0` = 每轮都跑。 */
  minIntervalMs: number;
  /** 启动时那一次是否也跑（`false` = 等一个周期才上场）。 */
  runOnStart: boolean;
  /** 依赖模块是否可用；`false` = 这一轮会被整轮跳过（降级闸门）。 */
  enabled: boolean;
  /** 上次执行时刻（ISO）；从没跑过缺省。 */
  lastRunAt?: string | undefined;
  /** 下次最早可能执行的时刻（ISO）；调度器停着时缺省。 */
  nextRunAt?: string | undefined;
}

/** 周期任务监测视图（`/api/tasks`）：统一节拍 + 全部任务 + 部署监测的待重启状态。 */
export interface AdminApiTasksView {
  /** 统一扫描周期（毫秒）；`0` = 所有周期任务都停着。 */
  intervalMs: number;
  /** 定时器是否在跑。 */
  started: boolean;
  tasks: AdminApiTaskItem[];
  /** 待生效的部署（发现新版本、宽限期内）；没有就不带这个字段。 */
  deploy?:
    | {
        targetVersion: string;
        currentVersion: string;
        detectedAt: string;
        deadlineAt: string;
      }
    | undefined;
}

/** 运维只读（`/api/health`，P1）：把 `/status proc` 的内容接进后台。 */
export interface AdminApiHealthView {
  process: {
    /** 本进程运行的版本（`runningVersionOf()`）。 */
    runningVersion: string;
    /** 磁盘上的版本（部署后可能已经更新）。 */
    diskVersion: string;
    /**
     * 本进程加载的产物指纹（`distFingerprint()`，启动时固化）；没有自证文件时缺省。
     *
     * 与 `/status proc`、启动日志同一份（ADR-0065）：回答「这份进程跑的到底是哪份 dist」。
     */
    distFingerprint?: string | undefined;
    /** 本进程加载的构建来源 commit（`build-info.json`）；没有自证文件时缺省。 */
    buildInfoCommit?: string | undefined;
    uptimeMs: number;
    startedAt: string;
    pid: number;
    node: string;
    platform: string;
    arch: string;
    rss: number;
    heapUsed: number;
    heapTotal: number;
    /** 运行模式：`official` / `fake`。 */
    mode: string;
  };
  database: {
    driver: string;
    migrationIssues: Array<{ step: string; error: string }>;
  };
  queue: {
    pending: number;
    failures: number;
    lastError?: string | undefined;
  };
  notify: {
    subscribers: number;
    deliveries: number;
  };
  modules: Array<{
    key: string;
    label: string;
    state: string;
    error?: string | undefined;
  }>;
  /** 恢复现场：最近一次重启失败 / 回滚留下的证据（只读，文件在就报）。 */
  restart: {
    failure?:
      | { reason: string; at?: string | undefined; code?: number | undefined }
      | undefined;
    rollback?: { reason: string; at: string } | undefined;
    /** `data/dist-broken/` 是否存在（说明历史上换过一次坏构建）。 */
    brokenBuild: boolean;
  };
  /**
   * 部署状态（ADR-0065）：当前生效版本 + 可回滚版本。
   *
   * 后台「状态」页据此显示「回滚到上一版本」按钮；没有安装器 / 没有上一个包时不带这个字段。
   */
  deploy?: AdminApiDeployState | undefined;
}

/** 回滚入口的进度快照（`/api/health` 与后台「状态」页用）。 */
export interface AdminApiDeployState {
  /** 当前生效的版本（`data/deploy-state.json` 的 `appliedVersion`）。 */
  appliedVersion: string;
  /** 可回滚到的版本（没有就不带这个字段）。 */
  rollbackVersion?: string | undefined;
}

/** 回滚回执：`vX → vY` + 人话结果（与指令层回执同一份口径）。 */
export interface AdminApiDeployRollbackResult {
  ok: boolean;
  /** 回滚前的版本（回执里的 `vX`）。 */
  fromVersion: string;
  /** 回滚到的版本（回执里的 `vY`）。 */
  toVersion: string;
  message: string;
}

/**
 * 降级模块「重试加载」的结果（运维写，平台超管 240）。
 *
 * 与机器人 `/status proc` 里那个「重试加载」按钮**同一个领域入口**（`HealthRegistry.retry`）：
 * 只重跑该模块的 `load()`（幂等），不动业务数据、不重启进程。
 */
export interface AdminApiModuleRetryResult {
  module: {
    key: string;
    label: string;
    state: string;
    error?: string | undefined;
  };
  /** 重试后是否恢复（`state === "ready"`）。仍失败时为 `false`，原因在 `module.error` 与 `message`。 */
  recovered: boolean;
  message: string;
}

/** 入口能提供、server 自己算不出来的那部分状态。 */
export interface AdminApiStatusExtra {
  database: string;
  migrationIssues: number;
  /** 当前未用且未过期的登录令牌数。 */
  activeTokens?: number | undefined;
}

/** 状态、周期任务、模块健康与部署回滚：读端点的数据源。 */
export interface AdminApiOpsReaders {
  /** 运维只读（`/api/health`）：只读巡检模式没有进程内状态，不装配。 */
  health?: (() => Promise<AdminApiHealthView>) | undefined;
}

/** 状态、周期任务、模块健康与部署回滚：写操作。 */
export interface AdminApiOpsWriters {
  /**
   * 重试加载一个降级模块（平台超管 240；幂等，只重跑该模块的 `load()`）。
   *
   * 与机器人 `/status proc` 的「重试加载」同一入口 —— 修好数据 / 环境后不用重启进程。
   * 只读巡检模式没有健康注册表，writer 抛 `unavailable`。
   */
  retryModule(key: string, actorId: string): Promise<AdminApiModuleRetryResult>;
  /**
   * 回滚到上一个版本（ADR-0065；平台超管 240）。
   *
   * 与机器人 `/status proc` 卡片上的「回滚上一版」**同一个安装器**：重新应用
   * `data/packages/` 里的上一个包（同一套指纹自证 → 整目录替换 → 重启），
   * 回执写明 `vX → vY`。只读巡检模式没有安装器 → 503。
   */
  rollbackDeploy(actorId: string): Promise<AdminApiDeployRollbackResult>;
}
