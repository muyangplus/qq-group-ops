import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { DiagnosticsDeps } from "./diagnostics.js";
import type { HealthRegistry } from "../../kernel/health.js";
import type { AuditLog } from "../audit/audit.js";
import type { JoinAuditService } from "../join/joinAudit.js";
import type { NotificationService } from "../notifications/notifications.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { GroupConfigStore } from "../rules/groupConfig.js";
import type { GroupMessageModeRegistry } from "../rules/groupMessageMode.js";
import type { PlatformSettingsStore } from "../settings/platformSettings.js";
import type { DataMigrationService } from "./dataMigration.js";
import type { InstallerControl } from "./deployInstaller.js";
import type { DeployControl } from "./deployWatcher.js";
import type { RestartHook } from "./restart.js";
import type { StopHook, StopService } from "./stop.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface OpsContext {
  readonly helpers: CommandHelpers;
  /** 模块健康与功能闸门；未装配时不做闸门判断（纯单测场景）。 */
  readonly health: HealthRegistry | undefined;
  /** 平台热配置（`/config`）；未装配时该指令拒绝执行。 */
  readonly platform: PlatformSettingsStore | undefined;
  /** 进程级诊断依赖（`/status proc`）：配置摘要 + 写队列；未装配时只显示进程自身信息。 */
  readonly diagnostics: DiagnosticsDeps | undefined;
  readonly permissions: PermissionService;
  readonly joinAudit: JoinAuditService;
  readonly configStore: GroupConfigStore;
  readonly auditLog: AuditLog;
  readonly groupMessageMode: GroupMessageModeRegistry | undefined;
  readonly notifications: NotificationService | undefined;
  /** `/restart` 的重启钩子；未装配时该指令拒绝执行。 */
  readonly restart: RestartHook | undefined;
  /** 停机 / 静默状态（`/stop`、`/stop <时长>`、`/start`，ADR-0070）；未装配时这些指令拒绝执行。 */
  readonly stop: StopService | undefined;
  /** `/stop`（立即停机）的钩子：由 `main.ts` 注入；未装配时只能静默、不能停进程。 */
  readonly stopProcess: StopHook | undefined;
  /** 一次性数据迁移（`/migrate`，仅全局超管、只私信）；未装配时该指令拒绝执行。 */
  readonly migrate: DataMigrationService | undefined;
  /** 部署监测（新版本自动重启）的控制面；未装配时没有待重启状态。 */
  readonly deploy: DeployControl | undefined;
  /** 包安装器的控制面（回滚到上一版本）；未装配时没有回滚入口。 */
  readonly install: InstallerControl | undefined;
}
