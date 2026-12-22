import type { Logger } from "../kernel/logger.js";
import type { AdminTokenRepository } from "./adminTokenRepository.js";
import type { AdminApiConfig, AdminApiHotConfig } from "./config.js";
import type {
  AdminApiAuditReader,
  AdminApiDeniedInput,
  AdminApiReadAccess,
  AdminApiReaders,
  AdminApiSettingsView,
  AdminApiStatusExtra,
  AdminApiTasksView,
  AdminApiWriters,
} from "./contract/index.js";
import type { AdminApiEntityRef } from "./entityRef.js";
import type { AdminApiPermissionsView } from "./permissions.js";
import type { WindowRateLimiter } from "./rateLimit.js";
import type { SessionStore } from "./session.js";

export interface AdminApiServerOptions {
  config: AdminApiConfig;
  tokens: AdminTokenRepository;
  sessions?: SessionStore | undefined;
  limiter?: WindowRateLimiter | undefined;
  exchangeLimiter?: WindowRateLimiter | undefined;
  now?: (() => Date) | undefined;
  logger?: Logger | undefined;
  version?: string | undefined;
  /**
   * 构建自证（ADR-0065）：`dist/` 指纹、构建来源 commit、当前生效版本与可回滚版本，
   * 暴露在 `/healthz` 与 `/api/health` 的进程信息里。留空表示「没有自证文件」（源码直接跑）。
   */
  distFingerprint?: string | undefined;
  buildInfoCommit?: string | undefined;
  appliedVersion?: string | undefined;
  rollbackVersion?: string | undefined;
  uptimeMs?: (() => number) | undefined;
  /**
   * 只读状态来源（E1-c）：数据库类型与启动期迁移问题数由入口注入；
   * 会话数等本进程信息由 server 自己补。
   */
  statusProvider?: (() => Promise<AdminApiStatusExtra> | AdminApiStatusExtra) | undefined;
  /**
   * 周期任务监测（`/api/tasks`，平台级只读）：统一扫描周期 + 每个任务的上次/下次执行。
   *
   * 只读巡检模式（`pnpm admin:api`）没有调度器，不装配 → 该端点回 503 并说明原因。
   */
  tasksProvider?: (() => AdminApiTasksView | undefined) | undefined;
  /**
   * 配置视图（`/api/settings`）：可改的热改项 + `.env` 只读项（密钥类不回传值）。
   *
   * 只读巡检进程没有内存态配置存储，不装配 → 该端点回 503。
   */
  settingsProvider?: (() => AdminApiSettingsView | undefined) | undefined;
  /** 审计记录读取器（E1-c `/api/audit`）；未装配时该端点回 503。 */
  auditReader?: AdminApiAuditReader | undefined;
  /**
   * 管理 API 的三项热配置（会话 TTL / 令牌 TTL / 限流）的**当前值**。
   *
   * 不传时退回 `config` 里的内置默认值；机器人进程传
   * `() => readAdminApiHotConfig(platform)`，于是 `/config` 改完立即生效（ADR-0066）。
   */
  hotConfig?: (() => AdminApiHotConfig) | undefined;
  /** 只读数据源（E1-c）：待审批与规则覆盖。未装配时对应端点回 503。 */
  readers?: AdminApiReaders | undefined;
  /**
   * 管理前台静态资源目录（E2-e）：给了就由本服务托管 `web/dist`（`/`、`/login` 等页面），
   * 目录不存在时自动跳过；留空/不传则完全交给 nginx 等外部托管。
   */
  webRoot?: string | undefined;
  /**
   * 写端点（E1-d）：审批 / 规则 / 活动状态 / 名单导出。未装配时对应端点回 503。
   *
   * 只有机器人进程内的回环监听口会装配它；`pnpm admin:api` 只读巡检模式不装配。
   */
  writers?: AdminApiWriters | undefined;
  /** 权限画像（E2-d）：给 `/auth/me` 附带，前端据此隐藏入口（服务端仍强校验）。 */
  permissionsOf?: ((userId: string) => Promise<AdminApiPermissionsView>) | undefined;
  /**
   * 登录账号的**展示信息**（E2-f）：给 `/auth/me` 附带 `user`（`AdminApiEntityRef`），
   * 顶栏因此能显示「QQ号 → 短码 → 完整 openid」而不是把 32 位 openid 摊在页头。
   *
   * 未装配时前端退回 `userId` 原文（与其它展示点的兜底一致）。
   */
  userRefOf?:
    | ((userId: string) => Promise<AdminApiEntityRef | undefined> | AdminApiEntityRef | undefined)
    | undefined;
  /**
   * 只读端点的门槛（E1-g）：取该账号的只读范围。未装配时按「已登录管理员」全量放行
   * （只读巡检模式与单元测试走这条路），装配后每个只读端点都按下面的口径裁剪或 403。
   */
  readAccessOf?: ((userId: string) => Promise<AdminApiReadAccess>) | undefined;
  /** 只读权限被拒时写审计（E1-b 第 9 条）；未装配时只留日志。 */
  auditDenied?: ((input: AdminApiDeniedInput) => void) | undefined;
}
