import type { AdminTokenRepository } from "../adminApi/adminTokenRepository.js";
import { createAdminApiBackend } from "../adminApi/backend.js";
import type { AdminApiConfig, AdminApiHotConfig } from "../adminApi/config.js";
import { RichMessageSender } from "../bot/richMessages.js";
import type { MigrationResult } from "../infra/db/migrate.js";
import { WriteQueue } from "../infra/db/writeQueue.js";
import type { QQOfficialAPI } from "../infra/qq/qqOfficial.js";
import { HealthRegistry } from "../kernel/health.js";
import type { TickSchedulerState } from "../kernel/tickScheduler.js";
import { ActivityService } from "../modules/activity/activity.js";
import { ActivityCardService } from "../modules/activity/activityCards.js";
import type { ActivityDetailsRepository } from "../modules/activity/activityDetailsRepository.js";
import type { ActivityGroupRepository } from "../modules/activity/activityGroupRepository.js";
import type { ActivityNotificationRepository } from "../modules/activity/activityNotificationRepository.js";
import { ActivityNotificationService } from "../modules/activity/activityNotifications.js";
import type { ActivityRepository } from "../modules/activity/activityRepository.js";
import type { ActivitySettingsRepository } from "../modules/activity/activitySettingsRepository.js";
import type { ActivitySubscriptionRepository } from "../modules/activity/activitySubscriptionRepository.js";
import type { ActivityAnswerRepository } from "../modules/activity/activityAnswerRepository.js";
import type { ActivityWaitlistRepository } from "../modules/activity/activityWaitlistRepository.js";
import { ScheduledAnnouncementService } from "../modules/announcements/scheduledAnnouncements.js";
import { AuditLogStore } from "../modules/audit/audit.js";
import type { AuditRepository } from "../modules/audit/auditRepository.js";
import { ExportService } from "../modules/audit/export.js";
import { BlacklistService } from "../modules/blacklist/blacklist.js";
import type { BlacklistRepository } from "../modules/blacklist/blacklistRepository.js";
import type { FirstMenuPushState } from "../modules/guide/firstMenuPush.js";
import type { MenuDeliveryRepository } from "../modules/guide/menuDeliveryRepository.js";
import { TestMenuService } from "../modules/guide/testMenu.js";
import { DisplayNameService } from "../modules/identity/displayNames.js";
import type { IdentityBindingRepository } from "../modules/identity/identityBindingRepository.js";
import { IdentityMapService } from "../modules/identity/identityMap.js";
import type { PublicProfileRepository } from "../modules/identity/publicProfileRepository.js";
import { PublicProfileService } from "../modules/identity/publicProfiles.js";
import type { ShortCodeRepository } from "../modules/identity/shortCodeRepository.js";
import { ShortCodeService } from "../modules/identity/shortCodes.js";
import { JoinAuditService } from "../modules/join/joinAudit.js";
import { JoinRequestSyncService } from "../modules/join/joinAuditSync.js";
import type { JoinRequestRepository } from "../modules/join/joinRequestRepository.js";
import type { JoinReminderService } from "../modules/notifications/joinReminder.js";
import type {
  NotificationDeliveryRepository,
  NotificationSubscriptionRepository,
} from "../modules/notifications/notificationRepository.js";
import { NotificationService } from "../modules/notifications/notifications.js";
import { NotifyTopicLevelStore } from "../modules/notifications/notifyTopics.js";
import type { InstallerControl } from "../modules/ops/deployInstaller.js";
import type { DeployControl } from "../modules/ops/deployWatcher.js";
import type {
  RestartHook,
  RestartRequestHandler,
} from "../modules/ops/restart.js";
import { StopService, type StopHook } from "../modules/ops/stop.js";
import type { PermissionRepository } from "../modules/permissions/permissionRepository.js";
import { PermissionService } from "../modules/permissions/permissions.js";
import { PrivacyService } from "../modules/privacy/privacy.js";
import type { JoinListService } from "../modules/join/joinList.js";
import type { JoinListRepository } from "../modules/join/joinListRepository.js";
import type { MemberChangeRepository } from "../modules/join/memberChangeRepository.js";
import type { RuleChangeRepository } from "../modules/rules/ruleChangeRepository.js";
import type { RuleHistoryService } from "../modules/rules/ruleHistory.js";
import type { MemberChangeService } from "../modules/join/memberChanges.js";
import type { FeedbackRepository } from "../modules/feedback/feedbackRepository.js";
import type { FeedbackService } from "../modules/feedback/feedbackService.js";
import type { FormRepository } from "../modules/forms/formRepository.js";
import type { FormService } from "../modules/forms/formService.js";
import { PollService } from "../modules/polls/pollService.js";
import type { PollRepository } from "../modules/polls/pollRepository.js";
import type { PrivacyRepository } from "../modules/privacy/privacyRepository.js";
import type { ClassAliasRepository } from "../modules/profile/classAliasRepository.js";
import type { PrivateFaqRepository } from "../modules/faq/faqRepository.js";
import type { PrivateFaqService } from "../modules/faq/faqService.js";
import { ClassAliasService } from "../modules/profile/classAliases.js";
import type { UserProfileRepository } from "../modules/profile/userProfileRepository.js";
import { UserProfileService } from "../modules/profile/userProfiles.js";
import { GroupConfigStore } from "../modules/rules/groupConfig.js";
import type { GroupConfigRepository } from "../modules/rules/groupConfigRepository.js";
import { GroupMessageModeRegistry } from "../modules/rules/groupMessageMode.js";
import type { GroupMessageModeRepository } from "../modules/rules/groupMessageModeRepository.js";
import type { GroupSettingsRepository } from "../modules/rules/groupSettingsRepository.js";
import type { AppealRepository } from "../modules/sanctions/appealRepository.js";
import { AppealService } from "../modules/sanctions/appeals.js";
import { ModerationNotifier } from "../modules/sanctions/moderationNotifier.js";
import type { PunishmentRepository } from "../modules/sanctions/punishmentRepository.js";
import { PunishmentService } from "../modules/sanctions/punishments.js";
import { PlatformSettingsStore } from "../modules/settings/platformSettings.js";
import type { PlatformSettingsRepository } from "../modules/settings/platformSettingsRepository.js";
import type { LineListStore } from "../infra/download/lineList.js";
import { CommandService } from "./commandService.js";
import { EventRouter } from "./eventRouter.js";
import type { RepositorySet } from "./persistence.js";

export interface Runtime {
  mode: "official" | "fake";
  api: QQOfficialAPI;
  /** 模块健康与功能闸门（层 1 隔离加载 / 层 2 拒绝执行）。 */
  health: HealthRegistry;
  /** 平台热配置（`/config`）：`.env` 默认 + 数据库覆盖，读时取值。 */
  platform: PlatformSettingsStore;
  auditLog: AuditLogStore;
  joinAudit: JoinAuditService;
  /** 与官方待审批列表对账（`/sync` 与周期对账任务共用）。 */
  joinSync: JoinRequestSyncService;
  configStore: GroupConfigStore;
  groupMessageMode: GroupMessageModeRegistry;
  identityMap: IdentityMapService;
  /** QQ 昵称与头像（只给管理后台展示）。 */
  publicProfiles: PublicProfileService;
  permissions: PermissionService;
  activity: ActivityService;
  activityCards: ActivityCardService;
  /** 活动通知：按群订阅 + 去重封顶的私信推送。 */
  activityNotifications: ActivityNotificationService;
  userProfiles: UserProfileService;
  classAliases: ClassAliasService;
  privateFaq: PrivateFaqService;
  exportService: ExportService;
  notifications: NotificationService;
  /** 通知话题门槛（全局一套，存 `group_settings.__default__`）。 */
  notifyTopics: NotifyTopicLevelStore;
  /** 机器人定时发言（每群群管 130 各自配；默认关闭，走统一计时器触发）。 */
  scheduledAnnouncements: ScheduledAnnouncementService;
  /** 入群申请超时提醒。 */
  joinReminder: JoinReminderService;
  /** 各群的入群名单（只用来核对）。 */
  joinLists: JoinListService;
  /** 群成员进出记录。 */
  memberChanges: MemberChangeService;
  ruleHistory: RuleHistoryService;
  /** 群投票。 */
  polls: PollService;
  /** 信息收集表。 */
  forms: FormService;
  /** 举报和意见箱。 */
  feedback: FeedbackService;
  /** `/restart` 的重启钩子（未装配时该指令拒绝执行）。 */
  restart: RestartHook;
  /** 停机 / 静默状态（`/stop`、`/stop <时长>`、`/start`，ADR-0070）。 */
  stop: StopService;
  /** `/stop`（立即停机）的钩子；未装配时 `available === false`（只能静默）。 */
  stopProcess: StopHook;
  /** 部署监测（新版本自动重启）的控制面；未装配时没有待重启状态。 */
  deploy: DeployControl | undefined;
  /**
   * 包安装器的控制面（ADR-0065）：`/status proc` 卡片与后台「状态」页的
   * 「回滚到上一版本」入口用它读回滚目标、发起回滚；未装配时没有回滚入口。
   */
  installer: InstallerControl | undefined;
  /** §A5 黑名单（本群 / 全局）。 */
  blacklist: BlacklistService;
  /** §B7 处罚记录与卡片动作。 */
  punishments: PunishmentService;
  /** §B8 申诉记录。 */
  appeals: AppealService;
  /** 处罚 / 申诉私信卡片的渲染与推送。 */
  moderationNotifier: ModerationNotifier;
  shortCodes: ShortCodeService;
  display: DisplayNameService;
  writeQueue: WriteQueue;
  router: EventRouter;
  /** 管理员指令（gatewayRunner 用它渲染首次私信的主菜单）。 */
  commandService: CommandService;
  /** 富消息发送器（Markdown + 按钮，含被动回复与三级降级）。 */
  richMessages: RichMessageSender;
  /** 下载线路清单：全程序共用一份。 */
  lineLists: LineListStore;
  /** 个人数据匿名化 / 导出（`/data`，D7）：暴露出来便于诊断「是否装了仓储」（`configured`）。 */
  privacy: PrivacyService;
  /** 私信首次交互主菜单的去重状态（dev 内存 / 正式入库）。 */
  menuState: FirstMenuPushState;
  /** 回调按钮翻页试验（`/testmenu`）。 */
  testMenu: TestMenuService;
  /**
   * 管理 API 的**同进程回环监听口**数据源（E1-d）。
   *
   * `ADMIN_API_ENABLED` 未开启时为 `undefined`；有值时由 `main.ts` 起第二个
   * Fastify 监听口，读写都落在本进程这同一份服务图上（见 docs/ADMIN-API.md §2）。
   */
  adminApiHost: AdminApiHostSource | undefined;
  /** 从数据库载入全部持久化状态；未配置数据库时为空操作。 */
  load(): Promise<void>;
  /**
   * 给现有全局超管补「超管专属话题默认开」的订阅行（**写库**，ADR-0069）。
   *
   * 只在**正常启动路径**上调用（`main.ts`，排在自检早退之后）：它**不在 `load()` 里**，
   * 因为自检（`--check`）与只读巡检都会跑 `load()`，不该改持久化状态。
   * 调用后记得 `await flush()` 落库；返回这次补了几行（幂等）。
   */
  seedSuperAdminNotifications(): number;
  /** 等待所有排队写入落库。 */
  flush(): Promise<void>;
}

/** 起同进程管理 API 监听口所需的全部依赖。 */
export interface AdminApiHostSource {
  config: AdminApiConfig;
  /**
   * 三项热配置（会话 TTL / 令牌 TTL / 限流）的当前值来源 —— 读点在每次请求里现取，
   * 所以 `/config set adminApiSessionTtlMinutes …` 改完立即生效（ADR-0066）。
   */
  hotConfig: () => AdminApiHotConfig;
  /** 一次性登录令牌仓储；纯内存模式（无数据库）时为 `undefined`，没有它无法兑换令牌。 */
  tokens: AdminTokenRepository | undefined;
  /** 数据库类型（诊断用）：`memory` 时「没有令牌表」就出在这里。 */
  databaseDriver: string;
  /** 读 + 写后端：直接调本进程的领域服务，写端点自带权限校验与审计。 */
  backend: ReturnType<typeof createAdminApiBackend>;
  /** 构建自证（ADR-0065）：`/healthz` 暴露版本号、`dist` 指纹、commit 与回滚目标。 */
  buildIdentity?: AdminApiBuildIdentity | undefined;
}

/** `/healthz` 的构建自证信息（版本 / 指纹 / commit / 当前生效与可回滚版本）。 */
export interface AdminApiBuildIdentity {
  version: string;
  distFingerprint?: string | undefined;
  buildInfoCommit?: string | undefined;
  appliedVersion?: string | undefined;
  rollbackVersion?: string | undefined;
}

export interface RuntimeRepositories {
  audit?: AuditRepository;
  joinRequests?: JoinRequestRepository;
  groupConfigs?: GroupConfigRepository;
  groupSettings?: GroupSettingsRepository;
  identityBindings?: IdentityBindingRepository;
  publicProfiles?: PublicProfileRepository;
  groupMessageModes?: GroupMessageModeRepository;
  permissions?: PermissionRepository;
  activities?: ActivityRepository;
  activityDetails?: ActivityDetailsRepository;
  activityWaitlist?: ActivityWaitlistRepository;
  activityAnswers?: ActivityAnswerRepository;
  activitySettings?: ActivitySettingsRepository;
  activitySubscriptions?: ActivitySubscriptionRepository;
  activityNotifications?: ActivityNotificationRepository;
  /** 活动绑定群（§B4）：一个活动可发布 / 广播到多个群。 */
  activityGroups?: ActivityGroupRepository;
  notificationSubscriptions?: NotificationSubscriptionRepository;
  notificationDeliveries?: NotificationDeliveryRepository;
  /** §A5 黑名单（本群 / 全局）。 */
  blacklist?: BlacklistRepository;
  /** §B7 处罚记录。 */
  punishments?: PunishmentRepository;
  /** §B8 申诉记录。 */
  appeals?: AppealRepository;
  shortCodes?: ShortCodeRepository;
  userProfiles?: UserProfileRepository;
  classAliases?: ClassAliasRepository;
  privateFaqs?: PrivateFaqRepository;
  menuDeliveries?: MenuDeliveryRepository;
  joinLists?: JoinListRepository;
  memberChanges?: MemberChangeRepository;
  ruleChanges?: RuleChangeRepository;
  polls?: PollRepository;
  forms?: FormRepository;
  feedback?: FeedbackRepository;
  /** 平台级热配置（`/config`）。 */
  platformSettings?: PlatformSettingsRepository;
  /** 个人数据匿名化 / 导出（`/data`，D7）。 */
  privacy?: PrivacyRepository;
  /** 管理 API 的一次性登录令牌（E1）。 */
  adminTokens?: AdminTokenRepository;
}

export interface RuntimeDependencies {
  repositories?: RuntimeRepositories;
  /**
   * `/restart` 的落点：由 `main.ts` 注入「写重启回执 + 优雅关闭 + 进程退出」。
   * 缺省（纯单测 / 没有进程管理器）时 `runtime.restart.available === false`，
   * `/restart` 会明确拒绝而不是把进程杀掉。
   */
  onRestartRequested?: RestartRequestHandler | undefined;
  /**
   * `/stop`（立即停机）的落点：由 `main.ts` 注入「写留痕 + 优雅关闭 + 进程退出（**不自启**）」。
   * 缺省（纯单测 / 没有进程管理器）时 `stopProcess.available === false`，`/stop` 只提供静默。
   */
  onStopRequested?:
    | ((info: { requestedBy: string; reason?: string | undefined }) => boolean)
    | undefined;
  /**
   * 停机 / 静默状态文件（ADR-0070）；缺省 `data/stop-state.json`。
   * 单测把它指到临时目录，避免碰仓库里的 `data/`。
   */
  stopStateFile?: string | undefined;
  /** 部署监测（新版本自动重启）的控制面；由 `main.ts` 构造后注入。 */
  deploy?: DeployControl | undefined;
  /** 包安装器的控制面（回滚入口）；由 `main.ts` 构造后注入；未装配时没有回滚按钮。 */
  installer?: InstallerControl | undefined;
  /**
   * 周期任务状态的取值函数（管理 API 的 `/api/tasks`）。
   *
   * 为什么是函数：调度器在 `main.ts` 里**晚于本运行时创建**（先起监听口、再建调度器），
   * 所以只能等请求进来时再取。
   */
  tickTasks?: (() => TickSchedulerState | undefined) | undefined;
  /** 启动期迁移的非致命问题（`main.ts` 从 persistence 透传，供 `/status proc` 展示）。 */
  migration?: MigrationResult | undefined;
  /** 数据库类型（`sqlite` / `postgres` / `memory`）：管理 API 的 `/api/status` 展示用。 */
  databaseDriver?: string | undefined;
}

/**
 * 把整份 `Persistence`（或 `createRepositories()` 的产物）当仓储集合传给 `createRuntime`。
 *
 * 为什么要这个适配器：以前 `main.ts` 与测试替身是**逐个列举**仓储键的，结果各漏了几个
 * （生产路径漏 `privacy` 与 `adminTokens` → `/data` 与 `/admin login` 在真机上直接报「未装配」；
 * 测试替身还漏了 `platformSettings` / `blacklist` / `punishments` / `appeals` / `menuDeliveries`）。
 * 现在只在 `src/infra/db/persistence.ts` 的 `createRepositories()` 里装配一次，这里做一次**编译期**转换：
 * `RepositorySet` 必须覆盖 `RuntimeRepositories` 要求的每一个键，否则 `pnpm typecheck` 直接报错。
 */
export function toRuntimeRepositories(
  repositories: RepositorySet,
): RuntimeRepositories {
  return repositories;
}
