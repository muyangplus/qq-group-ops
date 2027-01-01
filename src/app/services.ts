import { RichMessageSender } from "../bot/richMessages.js";
import { WriteQueue } from "../infra/db/writeQueue.js";
import { LineListStore } from "../infra/download/lineList.js";
import { mirrorsFor } from "../infra/download/lines.js";
import { instrumentQQOfficialAPI } from "../infra/qq/instrumentation.js";
import type { Settings } from "../kernel/config.js";
import { PlatformLevel } from "../kernel/enums.js";
import { getLogger } from "../kernel/logger.js";
import { ActivityService } from "../modules/activity/activity.js";
import { ActivityCardService } from "../modules/activity/activityCards.js";
import { ActivityExportService } from "../modules/activity/activityExport.js";
import { ActivityNotificationService } from "../modules/activity/activityNotifications.js";
import { ActivityStatsService } from "../modules/activity/activityStats.js";
import {
  AnnouncementImageStore,
  ScheduledAnnouncementService,
  ScheduledAnnouncementStore,
} from "../modules/announcements/scheduledAnnouncements.js";
import { AuditLogStore } from "../modules/audit/audit.js";
import { ExportService } from "../modules/audit/export.js";
import { BlacklistService } from "../modules/blacklist/blacklist.js";
import { PrivateFaqService } from "../modules/faq/faqService.js";
import { DisplayNameService } from "../modules/identity/displayNames.js";
import { IdentityMapService } from "../modules/identity/identityMap.js";
import { PublicProfileService } from "../modules/identity/publicProfiles.js";
import {
  reserveGlobalCode,
  SHORT_CODE_LENGTH,
  ShortCodeService,
} from "../modules/identity/shortCodes.js";
import { JoinApprovalService } from "../modules/join/joinApproval.js";
import { JoinAuditService } from "../modules/join/joinAudit.js";
import { JoinRequestSyncService } from "../modules/join/joinAuditSync.js";
import { JoinRuleEvaluator } from "../modules/join/joinRules.js";
import { JoinListService } from "../modules/join/joinList.js";
import { RuleHistoryService } from "../modules/rules/ruleHistory.js";
import { MemberChangeService } from "../modules/join/memberChanges.js";
import { MessageGuardService } from "../modules/moderation/messageGuard.js";
import { RuleEngine } from "../modules/moderation/ruleEngine.js";
import { JoinReminderService } from "../modules/notifications/joinReminder.js";
import { EveryoneMentionService } from "../modules/notifications/everyoneMention.js";
import { NotificationService } from "../modules/notifications/notifications.js";
import { NotifyTopicLevelStore } from "../modules/notifications/notifyTopics.js";
import { DataMigrationService } from "../modules/ops/dataMigration.js";
import { backupDatabase } from "../modules/ops/dbBackup.js";
import { createRestartHook } from "../modules/ops/restart.js";
import {
  StopService,
  STOP_STATE_FILE,
  type StopHook,
} from "../modules/ops/stop.js";
import { PermissionService } from "../modules/permissions/permissions.js";
import { FeedbackService } from "../modules/feedback/feedbackService.js";
import { FormService } from "../modules/forms/formService.js";
import { PollService } from "../modules/polls/pollService.js";
import { PrivacyService } from "../modules/privacy/privacy.js";
import { ClassAliasService } from "../modules/profile/classAliases.js";
import { UserProfileService } from "../modules/profile/userProfiles.js";
import {
  GroupConfigStore,
  DEFAULT_GROUP_ID,
} from "../modules/rules/groupConfig.js";
import { GroupMessageModeRegistry } from "../modules/rules/groupMessageMode.js";
import { AppealService } from "../modules/sanctions/appeals.js";
import { ModerationNotifier } from "../modules/sanctions/moderationNotifier.js";
import { PunishmentService } from "../modules/sanctions/punishments.js";
import { PlatformSettingsStore } from "../modules/settings/platformSettings.js";
import { processJoinRequest } from "./joinRequestIntake.js";
import { createOfficialApi } from "./officialApi.js";
import type { Runtime, RuntimeDependencies } from "./runtimeTypes.js";

/** 全部领域服务（一份进程一套；构造顺序 = 依赖顺序）。 */
export type Services = ReturnType<typeof createServices>;

/**
 * 构造领域服务并把它们接起来。
 *
 * 只做 `new` 与接线：不读库、不起定时器、不碰网络 —— 加载由 `healthModules.ts` 负责，
 * 指令 / 回调 / 事件的分发在 `runtime.ts` 里接。
 */
export function createServices(
  settings: Settings,
  dependencies: RuntimeDependencies,
) {
  const repositories = dependencies.repositories ?? {};
  const writeQueue = new WriteQueue();
  // 平台热配置（`/config`）：`.env` 是默认值，数据库覆盖优先；服务在用的时候读它
  const platform = new PlatformSettingsStore(
    settings,
    repositories.platformSettings,
    writeQueue,
  );
  const memberChanges = new MemberChangeService({
    repository: repositories.memberChanges,
    queue: writeQueue,
  });
  const api = instrumentQQOfficialAPI(
    createOfficialApi(settings),
    getLogger("runtime"),
    {
      aroundRemoveMember: (groupId, userId, remove) =>
        memberChanges.trackRemoval(groupId, userId, remove),
    },
  );
  /** 运行模式：有机器人凭据就是 official，否则 fake（管理 API 的运维页也要显示它）。 */
  const mode: Runtime["mode"] =
    settings.qqBotAppId && settings.qqBotClientSecret ? "official" : "fake";
  /**
   * 停机 / 静默（ADR-0070）：`/stop <时长>`、`/stop forever`、`/start`。
   * 状态存在 `data/stop-state.json`（启动早期就要生效，不能等连库）。
   */
  const stop = new StopService(dependencies.stopStateFile ?? STOP_STATE_FILE);
  const richMessages = new RichMessageSender(api, {
    /**
     * 出站守卫（ADR-0070）：静默期间**群聊一律不发**（整群都看得见），
     * 私信只发给**平台超管**（其余一律丢弃）—— 这样「所有群聊 / 私信功能静默」
     * 对所有发送路径都成立（指令回复、推送卡、定时发言、活动提醒…）。
     */
    sendGuard: (target, targetId) => {
      if (!stop.silenced()) {
        return true;
      }
      if (target === "group") {
        return false;
      }
      return permissions.meetsGlobal(targetId, PlatformLevel.GlobalSuperAdmin);
    },
  });
  const auditLog = new AuditLogStore(repositories.audit, writeQueue);
  const joinAudit = new JoinAuditService(
    auditLog,
    repositories.joinRequests,
    writeQueue,
  );
  // 待审批申请有效期（0 天 = 不自动过期）
  joinAudit.setPendingTtlMs(settings.joinRequestTtlDays * 24 * 60 * 60 * 1_000);
  const configStore = new GroupConfigStore(
    { groupId: DEFAULT_GROUP_ID },
    repositories.groupConfigs,
    writeQueue,
    repositories.groupSettings,
  );
  const ruleHistory = new RuleHistoryService(
    configStore,
    repositories.ruleChanges,
    writeQueue,
  );
  const groupMessageMode = new GroupMessageModeRegistry(
    repositories.groupMessageModes,
    writeQueue,
  );
  const identityMap = new IdentityMapService(repositories.identityBindings);
  const publicProfiles = new PublicProfileService({
    repository: repositories.publicProfiles,
    queue: writeQueue,
    appId: settings.qqBotAppId,
  });
  const shortCodes = new ShortCodeService(repositories.shortCodes, writeQueue);
  const display = new DisplayNameService(identityMap, shortCodes);
  const permissions = new PermissionService(
    { superAdminIds: new Set(settings.adminUserIds) },
    repositories.permissions,
    writeQueue,
  );
  const activity = new ActivityService(
    repositories.activities,
    writeQueue,
    repositories.activityDetails,
    {
      waitlistRepository: repositories.activityWaitlist,
      settingsRepository: repositories.activitySettings,
      groupRepository: repositories.activityGroups,
      answerRepository: repositories.activityAnswers,
    },
  );
  const activityCards = new ActivityCardService({
    activity,
    display,
    // 绑定群子卡里的群展示名：优先绑定号 / 短码，缺省显示内部群 ID
    groupLabel: (groupId) => display.group(groupId),
  });
  const userProfiles = new UserProfileService(
    repositories.userProfiles,
    writeQueue,
  );
  const classAliases = new ClassAliasService(
    repositories.classAliases,
    writeQueue,
  );
  const privateFaq = new PrivateFaqService({
    repository: repositories.privateFaqs,
    queue: writeQueue,
  });
  const exportService = new ExportService(permissions, auditLog);
  const joinRules = new JoinRuleEvaluator();
  const joinLists = new JoinListService({
    repository: repositories.joinLists,
    queue: writeQueue,
  });
  joinRules.setLists(joinLists);
  const notifyTopics = new NotifyTopicLevelStore(
    repositories.groupSettings,
    writeQueue,
  );
  const everyoneMention = new EveryoneMentionService({
    sender: richMessages,
    enabled: () => platform.get("mentionEveryoneEnabled"),
    repository: repositories.groupSettings,
    queue: writeQueue,
  });
  // 定时发言（TODO §5「已发版」；口径 ADR-0062）：每群一套任务，存群配置 KV（老库免迁移）；
  // 总开关与每小时上限都是热配置，读时取值 —— 关掉总开关只是不触发，任务本身不丢。
  const announcementStore = new ScheduledAnnouncementStore(
    repositories.groupSettings,
    writeQueue,
  );
  const scheduledAnnouncements = new ScheduledAnnouncementService({
    store: announcementStore,
    sender: richMessages,
    images: new AnnouncementImageStore(),
    everyoneMention,
    audit: auditLog,
    hourlyLimit: () => platform.get("scheduledAnnounceHourlyLimit"),
    groupLabel: (groupId) => display.group(groupId),
  });
  const polls = new PollService({
    repository: repositories.polls,
    queue: writeQueue,
    sender: richMessages,
    audit: auditLog,
  });
  const forms = new FormService({
    repository: repositories.forms,
    queue: writeQueue,
    sender: richMessages,
    audit: auditLog,
    retentionDays: () => platform.get("auditLogRetentionDays"),
  });
  const restart = createRestartHook(dependencies.onRestartRequested);
  const stopProcess: StopHook = {
    available: dependencies.onStopRequested !== undefined,
    request: (info) => dependencies.onStopRequested?.(info) ?? false,
  };
  const notifications = new NotificationService(api, permissions, {
    subscriptions: repositories.notificationSubscriptions,
    deliveries: repositories.notificationDeliveries,
    queue: writeQueue,
    identityMap,
    display,
    configStore,
    joinRules,
    memberChanges,
    notifyTopics,
    sender: richMessages,
  });
  const feedback = new FeedbackService({
    repository: repositories.feedback,
    settings: repositories.groupSettings,
    queue: writeQueue,
    permissions,
    identityMap,
    memberChanges,
    joinAudit,
    notifications,
    groupLabel: (groupId) => display.group(groupId),
    audit: auditLog,
  });
  // §A5 黑名单：本群踢人 + 官方群拉黑；全局黑名单踢出所有绑定群。
  const blacklist = new BlacklistService(api, {
    repository: repositories.blacklist,
    queue: writeQueue,
    auditLog,
    listBoundGroups: () =>
      identityMap.listGroups().map((group) => group.officialId),
  });
  // §B7/B8 处罚 / 申诉私信卡片：复用入群申请推送的发送通道与订阅表（频道 `punish`）。
  // §B8 申诉派发口径：管理员全部通知，审核员轮单（超时由 AppealWatcher 转下一位）。
  const moderationNotifier = new ModerationNotifier({
    notifications,
    permissions,
    groupLabel: (groupId) => display.group(groupId),
    userLabel: (userId) => display.user(userId),
    // 申诉人那张结果卡只给处理人的**短码**（不给 QQ 号/昵称）
    userShortLabel: (userId) => shortCodes.label("user", userId),
    // 热配置（/config）：申诉超时轮转按「用的时候」的当前值判断
    appealHoldMs: () => platform.get("appealHoldMinutes") * 60_000,
  });
  const punishments = new PunishmentService(api, blacklist, {
    repository: repositories.punishments,
    queue: writeQueue,
    auditLog,
    notifier: moderationNotifier,
  });
  const appeals = new AppealService({
    repository: repositories.appeals,
    queue: writeQueue,
  });
  const messageGuard = new MessageGuardService(
    api,
    new RuleEngine(),
    configStore,
    auditLog,
    permissions,
    richMessages,
    punishments,
    blacklist,
    {
      // 进群事件从 ADR-0088 起才有记录，更早的看入群申请；都有时取较晚的
      joinedAt: (groupId, userId) => {
        const joined = memberChanges.lastJoinedAt(groupId, userId);
        const approved = joinAudit.lastApprovedAt(groupId, userId);
        return joined && approved
          ? new Date(Math.max(joined.getTime(), approved.getTime()))
          : (joined ?? approved);
      },
      isKnownGroupNumber: (groupNumber) =>
        identityMap.resolveGroupId(groupNumber) !== undefined,
    },
  );
  const joinApproval = new JoinApprovalService(
    api,
    joinAudit,
    configStore,
    joinRules,
    blacklist,
  );
  const joinSync = new JoinRequestSyncService(api, joinAudit, {
    onApplicantSeen: (userId, nickname) =>
      publicProfiles.observe(userId, { nickname }),
    onDiscovered: ({ request, applicantName, questions }) =>
      processJoinRequest(
        joinApproval,
        notifications,
        {
          groupId: request.groupId,
          requestId: request.requestId,
          userId: request.userId,
          reason: request.reason,
          applicantName,
          questions,
        },
        { answerMayBeMissing: true },
      ),
  });
  const joinReminder = new JoinReminderService({
    joinAudit,
    joinSync,
    configStore,
    notifications,
    display,
    repository: repositories.groupSettings,
    queue: writeQueue,
  });
  const activityNotifications = new ActivityNotificationService(
    notifications,
    repositories.activityNotifications,
    // 满员广播是**群消息**：直接复用富消息发送器发到绑定群（不占用户私信额度）。
    {
      queue: writeQueue,
      dailyLimit: () => platform.get("activityNotifyDailyLimit"),
      ratePerSecond: () => platform.get("activityNotifyRatePerSecond"),
      groupSender: richMessages,
    },
  );
  /**
   * §B3 统计图片与 CSV 导出。
   *
   * - **统计图片**：`@napi-rs/canvas` 是**可选**依赖（动态 import）。字体系统优先
   *   （Windows 雅黑 / Linux Noto CJK / macOS 苹方），找不到才从
   *   `ACTIVITY_STATS_FONT_URL` 下载并缓存到 `data/fonts/`（gitignored，不随包提交），
   *   默认地址按「下载镜像」挑线路（ADR-0113）。
   *   拿不到依赖或字体只返回 `undefined`，由 `CommandService` 降级为文字统计卡
   *   —— 统计图是锦上添花，绝不能让启动或活动回调失败。
   * - **CSV 导出**：含学号/班级/学院等隐私字段，只私信给操作者本人。
   */
  const lineLists = new LineListStore();
  platform.offerChoices("downloadMirror", () => [
    { value: "auto", label: "自动（选择最快的线路）" },
    { value: "direct", label: "直连" },
    ...mirrorsFor(lineLists.current(), "github", "raw"),
  ]);
  const activityStats = new ActivityStatsService({
    api,
    fontUrl: () => platform.get("activityStatsFontUrl"),
    downloadMirror: () => platform.get("downloadMirror"),
    lineLists,
  });
  const activityExport = new ActivityExportService({
    sender: richMessages,
    profiles: userProfiles,
  });
  // 卡片服务与降级路径共用同一份能力判断：装配后管理卡才出现「统计图片」、
  // 名单卡才出现「导出 CSV」（条件渲染在 ActivityCardService 里）。
  activityCards.setActivityExtras({
    stats: activityStats,
    exportService: activityExport,
  });
  // 一次性数据迁移（`/migrate`）：只做存储层改写，改完把内存态整个重载
  // 迁移执行前自动备份数据库（SQLite 文件副本）
  const reloadPersistedState = async (): Promise<void> => {
    await Promise.all([
      configStore.load(),
      userProfiles.load(),
      shortCodes.load(),
      activity.load(),
    ]);
  };
  const flush = () => writeQueue.flush();
  const dataMigration = new DataMigrationService({
    flush,
    settings: repositories.groupSettings,
    profiles: repositories.userProfiles,
    activityDetails: repositories.activityDetails,
    shortCodes: repositories.shortCodes,
    generateCode: () => reserveGlobalCode(SHORT_CODE_LENGTH),
    backup: () => backupDatabase(settings.databaseTarget),
    reload: reloadPersistedState,
  });
  // 个人数据匿名化 / 导出（D7）：同样只做存储层改写，但要把**认人**的那几份内存态一起重载
  // （绑定、订阅、活动通知去重），否则本地还认得出被匿名化的人
  const privacy = new PrivacyService({
    repository: repositories.privacy,
    flush,
    reload: async () => {
      await Promise.all([
        reloadPersistedState(),
        identityMap.reload(),
        publicProfiles.load(),
        joinAudit.load(),
        punishments.load(),
        appeals.load(),
        notifications.load(),
        activityNotifications.load(),
        memberChanges.load(),
        polls.load(),
        forms.load(),
        feedback.load(),
      ]);
    },
    sender: richMessages,
  });

  return {
    writeQueue,
    platform,
    api,
    mode,
    stop,
    richMessages,
    auditLog,
    joinAudit,
    joinLists,
    memberChanges,
    configStore,
    ruleHistory,
    groupMessageMode,
    identityMap,
    publicProfiles,
    shortCodes,
    display,
    permissions,
    activity,
    activityCards,
    userProfiles,
    classAliases,
    privateFaq,
    exportService,
    joinRules,
    joinSync,
    joinReminder,
    notifyTopics,
    announcementStore,
    everyoneMention,
    scheduledAnnouncements,
    polls,
    forms,
    feedback,
    restart,
    stopProcess,
    notifications,
    blacklist,
    moderationNotifier,
    punishments,
    appeals,
    messageGuard,
    joinApproval,
    activityNotifications,
    activityStats,
    lineLists,
    activityExport,
    dataMigration,
    privacy,
  };
}
