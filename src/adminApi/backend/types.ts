import type { MigrationResult } from "../../infra/db/migrate.js";
import type { WriteQueue } from "../../infra/db/writeQueue.js";
import type { HealthRegistry } from "../../kernel/health.js";
import type { TickSchedulerState } from "../../kernel/tickScheduler.js";
import type { Activity, ActivityService } from "../../modules/activity/activity.js";
import type { ActivityExportService } from "../../modules/activity/activityExport.js";
import type { ActivityAnnouncement } from "../../modules/activity/activityLifecycleCommands.js";
import type { ScheduledAnnouncementService } from "../../modules/announcements/scheduledAnnouncements.js";
import type { AuditLogStore } from "../../modules/audit/audit.js";
import type { ExportService } from "../../modules/audit/export.js";
import type { BlacklistService } from "../../modules/blacklist/blacklist.js";
import type { FeedbackService } from "../../modules/feedback/feedbackService.js";
import type { FormService } from "../../modules/forms/formService.js";
import type { IdentityBindingRepository } from "../../modules/identity/identityBindingRepository.js";
import type { IdentityMapService } from "../../modules/identity/identityMap.js";
import type { ShortCodeService } from "../../modules/identity/shortCodes.js";
import type { JoinApprovalService } from "../../modules/join/joinApproval.js";
import type { JoinAuditService } from "../../modules/join/joinAudit.js";
import type { JoinRequestSyncService } from "../../modules/join/joinAuditSync.js";
import type { JoinListService } from "../../modules/join/joinList.js";
import type { JoinRuleEvaluator } from "../../modules/join/joinRules.js";
import type { MessageGuardService } from "../../modules/moderation/messageGuard.js";
import type { RuleHistoryService } from "../../modules/rules/ruleHistory.js";
import type { MemberChangeService } from "../../modules/join/memberChanges.js";
import type {
  NotificationDeliveryRepository,
  NotificationSubscriptionRepository,
} from "../../modules/notifications/notificationRepository.js";
import type { NotificationService } from "../../modules/notifications/notifications.js";
import type { PrivateMenuService } from "../../modules/guide/privateMenu.js";
import type { NotifyTopicLevelStore } from "../../modules/notifications/notifyTopics.js";
import type { InstallerControl } from "../../modules/ops/deployInstaller.js";
import type { DeployControl } from "../../modules/ops/deployWatcher.js";
import type { PermissionService } from "../../modules/permissions/permissions.js";
import type { PrivateFaqService } from "../../modules/faq/faqService.js";
import type { ClassAliasService } from "../../modules/profile/classAliases.js";
import type { UserProfileService } from "../../modules/profile/userProfiles.js";
import type { GroupConfigStore } from "../../modules/rules/groupConfig.js";
import type { GroupSettingsRepository } from "../../modules/rules/groupSettingsRepository.js";
import type { AppealService } from "../../modules/sanctions/appeals.js";
import type { ModerationNotifier } from "../../modules/sanctions/moderationNotifier.js";
import type { PunishmentService } from "../../modules/sanctions/punishments.js";
import type { PlatformSettingsStore } from "../../modules/settings/platformSettings.js";
import type { AdminTokenRepository } from "../adminTokenRepository.js";
import type { AuditFilters } from "../auditFilters.js";
import type {
  AdminApiAuditRecord,
  AdminApiDeniedInput,
  AdminApiRange,
  AdminApiReaders,
  AdminApiSettingsView,
  AdminApiSlice,
  AdminApiStatusExtra,
  AdminApiTasksView,
  AdminApiWriters,
} from "../contract/index.js";
import type { AdminApiEntities, AdminApiEntityRef } from "../entityRef.js";
import type { AdminApiPermissionsView } from "../permissions.js";

/** 写端点要调用的领域服务与审计入口（E1-d）。 */
export interface AdminApiBackendDeps {
  permissions: PermissionService;
  auditLog: AuditLogStore;
  joinAudit: JoinAuditService;
  /** 各群的入群名单；待审批里的核对结果由 `joinRules` 给。 */
  joinLists?: JoinListService | undefined;
  joinRules?: JoinRuleEvaluator | undefined;
  /** 群成员进出：待审批里的「曾离开本群」与报表的进出人数。 */
  memberChanges?: MemberChangeService | undefined;
  joinApproval: JoinApprovalService;
  configStore: GroupConfigStore;
  /** 规则改动记录；没装配时相关接口回 503。 */
  ruleHistory?: RuleHistoryService | undefined;
  /** 试一试消息规则用。 */
  messageGuard?: Pick<MessageGuardService, "preview"> | undefined;
  activity: ActivityService;
  activityExport: ActivityExportService;
  /**
   * 改活动字段：由机器人侧提供（`AdminCommandService.updateActivitySetting`），
   * 内部就是 `/activity set` 用的那个 `applyActivitySetting` —— 字段校验、满员广播、
   * 变更私信都与指令层一致，管理面不再写第二套。
   */
  updateActivitySetting?:
    | ((
        activityId: string,
        field: string,
        value: string,
      ) => Promise<{ ok: boolean; text: string }>)
    | undefined;
  /**
   * 把刚开放的活动发到各绑定群（卡片、按设置 @全体、私信订阅者），与指令「开放报名」同一条路径。
   *
   * 活动模块没启用时返回 undefined；只读巡检进程不装配。
   */
  announceActivity?:
    | ((
        activityId: string,
        operatorId: string,
      ) => Promise<ActivityAnnouncement | undefined>)
    | undefined;
  /**
   * 私信已报名和候补的人「活动已取消」，与指令「取消活动」同一条路径；返回要通知的人数。
   *
   * 没有通知服务时返回 undefined；只读巡检进程不装配。
   */
  notifyActivityCancelled?: ((activityId: string) => number | undefined) | undefined;
  /** 向 QQ 要一条活动分享链接；失败抛错。只读巡检进程不装配。 */
  createActivityShareLink?: ((activity: Activity) => Promise<string>) | undefined;
  /** 登录令牌仓储（`/api/status` 的 `activeTokens`）；内存模式为 undefined。 */
  adminTokens?: AdminTokenRepository | undefined;
  /**
   * 定时发言（本群群管 130 自治）：与群里 `/announce` **同一个领域服务**。
   *
   * 只读巡检进程没有内存态任务 → 不传（那个进程用自己的 reader 直接读 `group_settings`）。
   */
  scheduledAnnouncements?: ScheduledAnnouncementService | undefined;
  /** 话题订阅计数（只读原始行）；未接数据库时为 undefined。 */
  notificationSubscriptions?: NotificationSubscriptionRepository | undefined;
  /** 原始 `group_settings` 行（只读视图用；生效值一律以 `configStore` 为准）。 */
  groupSettings?: GroupSettingsRepository | undefined;
  /** 短码表：写端点接受 `#申请短码` 形式的路径参数。 */
  shortCodes?: ShortCodeService | undefined;
  /**
   * 展示层解析器（群号 / QQ号 → 短码 → 截断 id）。
   *
   * 不传时列表只回官方 id 自己当展示文本（只读巡检模式、单测里常见），
   * 传了就按用户口径优先出绑定号，完整长码留给详情行。
   */
  entities?: AdminApiEntities | undefined;
  /**
   * 周期任务状态的取值函数（`/api/tasks`）。
   *
   * 调度器在 `main.ts` 里**晚于运行时创建**（先起监听口、再建调度器），所以这里只能惰性取；
   * 没装配（只读巡检模式）时 `/api/tasks` 回 503。
   */
  tickTasks?: (() => TickSchedulerState | undefined) | undefined;
  /** 部署监测控制面：把「发现新版本、宽限期内」的状态一并展示在监测列表里。 */
  deploy?: DeployControl | undefined;
  /**
   * 包安装器控制面（ADR-0065）：后台「状态」页的回滚入口（读目标 + 发起回滚）。
   *
   * 只读巡检进程没有安装器 → `POST /api/deploy/rollback` 回 503。
   */
  installer?: InstallerControl | undefined;
  /**
   * 热改配置存储（`/api/settings` 的读写都走它）。
   *
   * 这是机器人 `/config` 用的**同一个**入口（校验 → 落库 → 立即生效），
   * 管理 API 不另造配置通路；没装配（只读巡检模式）时该端点回 503。
   */
  platform?: PlatformSettingsStore | undefined;
  /** 数据库类型（`/api/status`）。 */
  database?: string | undefined;
  /** 启动期迁移问题数（`/api/status`）。 */
  migrationIssues?: number | undefined;
  now?: (() => Date) | undefined;

  // ---------------------------------------------------------- P1 只读补齐
  /** 处罚记录（`/api/punishments`）；未装配时该端点回 503。 */
  punishments?: PunishmentService | undefined;
  /** 黑名单（`/api/blacklist`）。 */
  blacklist?: BlacklistService | undefined;
  /** 申诉（`/api/appeals`）。 */
  appeals?: AppealService | undefined;
  /** 申请人资料摘要（`/api/pending` 每项附带 `profile`）。 */
  userProfiles?: UserProfileService | undefined;
  /** 通知投递记录（`/api/notify/deliveries`）。 */
  notificationDeliveries?: NotificationDeliveryRepository | undefined;
  /** 通知服务：进程级投递 / 订阅计数（`/api/health`）。 */
  notifications?: NotificationService | undefined;
  /**
   * 模块健康注册表（`/api/health` 的模块列表与降级原因）。
   *
   * 传取值函数而不是实例：健康表要引用几乎所有服务，**创建在管理后端之后**，
   * 只能等请求进来时再取（与 `tickTasks` 同样的原因）。
   */
  health?: (() => HealthRegistry | undefined) | undefined;
  /** 写队列（`/api/health` 的「待写数据库」计数与最近错误）。 */
  writeQueue?: WriteQueue | undefined;
  /** 启动期迁移详情（`/api/health`；`migrationIssues` 只是它的条数）。 */
  migration?: MigrationResult | undefined;
  /** 运行模式（`fake` / `official`）：`/api/health` 展示用。 */
  mode?: string | undefined;
  /** 申请队列同步（`POST /api/join/sync`，与指令层 `/sync` 同一服务）。 */
  joinSync?: JoinRequestSyncService | undefined;
  /** 申诉结论的私信通道（与指令层同一套 `ModerationNotifier`）。 */
  moderationNotifier?: ModerationNotifier | undefined;
  /** 通知话题门槛存储（`/api/notify/levels` 的读写都走它，与 `/notify level` 同一份数据）。 */
  notifyTopics?: NotifyTopicLevelStore | undefined;
  /** 班级 / 学院 / 专业别名表（`/api/aliases` 的读写都走它，与 `/alias` 同一份数据）。 */
  classAliases?: ClassAliasService | undefined;
  /** 私信菜单（平台超管 240）；没装配时回 503。 */
  privateMenu?: PrivateMenuService | undefined;
  /** 私信常见问答（平台超管 240）；没装配时读写都回 503。 */
  privateFaq?: PrivateFaqService | undefined;
  /** 信息收集表（本群群管 130）；没装配时读写都回 503。 */
  forms?: FormService | undefined;
  /** 举报和意见箱（本群审核员 120）；没装配时读写都回 503。 */
  feedback?: FeedbackService | undefined;
  /** 身份映射（`/api/permissions` 把 QQ号 / #短码 解析成 openid）。 */
  identityMap?: IdentityMapService | undefined;
  /** 身份绑定表（`GET /api/identities` 的只读来源；不装配时退回内存映射）。 */
  identityBindings?: IdentityBindingRepository | undefined;
  /** 审计导出（`/api/audit/export.csv`，与指令层 `/export audit` 同一实现）。 */
  exportService?: ExportService | undefined;
}

/** 读 + 写：真实服务图上的管理 API 后端。 */
export interface AdminApiBackend extends AdminApiReaders, AdminApiWriters {
  status(): Promise<AdminApiStatusExtra>;
  audit(): Promise<AdminApiAuditRecord[]>;
  /** 审计的一页（新 → 旧）：先筛选，再只换算这一页。 */
  auditPage(
    filters: AuditFilters,
    range: AdminApiRange,
  ): Promise<AdminApiSlice<AdminApiAuditRecord>>;
  permissionsOf(userId: string): Promise<AdminApiPermissionsView>;
  /** 登录账号的展示信息（顶栏用）：QQ号 → 短码 → 完整 openid。 */
  userRefOf(userId: string): AdminApiEntityRef;
  /** 周期任务监测（`/api/tasks`）；没有调度器时返回 `undefined` → 端点回 503。 */
  tasks(): AdminApiTasksView | undefined;
  /** 配置视图（`/api/settings`）；没有内存态配置存储时返回 `undefined` → 端点回 503。 */
  settings(): AdminApiSettingsView | undefined;
  /** 只读权限被拒时写一条审计（E1-g / E1-b 第 9 条）。 */
  auditDenied(input: AdminApiDeniedInput): void;
}
