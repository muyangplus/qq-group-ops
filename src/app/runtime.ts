import { CallbackRouter } from "../bot/callbackRouter.js";
import { WriteQueue } from "../infra/db/writeQueue.js";
import {
  loadSettings,
  type MenuFirstPushMode,
  type Settings,
} from "../kernel/config.js";
import { getLogger } from "../kernel/logger.js";
import { setDisplayTimeZone } from "../kernel/timeFormat.js";
import {
  HotFirstMenuPushState,
  type FirstMenuPushState,
} from "../modules/guide/firstMenuPush.js";
import type { MenuDeliveryRepository } from "../modules/guide/menuDeliveryRepository.js";
import { TestMenuService } from "../modules/guide/testMenu.js";
import { MemberRoster } from "../modules/profile/memberRoster.js";
import type { HotSettingKey } from "../modules/settings/platformSettings.js";
import { createAdminApi } from "./adminApiSource.js";
import { CommandService, type CommandServiceOptions } from "./commandService.js";
import { EventRouter } from "./eventRouter.js";
import { createHealthRegistry } from "./healthModules.js";
import type { Runtime, RuntimeDependencies } from "./runtimeTypes.js";
import { createServices } from "./services.js";

const log = getLogger("runtime");

export function createRuntime(
  settings: Settings = loadSettings(),
  dependencies: RuntimeDependencies = {},
): Runtime {
  const repositories = dependencies.repositories ?? {};
  // 展示时区（卡片时间 + 日志时间）：默认 UTC+8，`TZ` / `TIMEZONE` 可覆盖
  if (!setDisplayTimeZone(settings.displayTimezone)) {
    log.warn("invalid display timezone, falling back to UTC+8", {
      displayTimezone: settings.displayTimezone,
    });
  }
  const services = createServices(settings, dependencies);
  const {
    writeQueue,
    platform,
    api,
    mode,
    stop,
    richMessages,
    auditLog,
    joinAudit,
    joinLists,
    joinReminder,
    memberChanges,
    ruleHistory,
    configStore,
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
    notifyTopics,
    scheduledAnnouncements,
    everyoneMention,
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
    dataMigration,
    privacy,
  } = services;

  const menuState = createFirstMenuPushState(
    () => platform.get("menuFirstPush"),
    repositories.menuDeliveries,
    writeQueue,
  );
  const health = createHealthRegistry(services, menuState);
  const adminApi = createAdminApi(services, dependencies, {
    commandContext: () => commandService.context,
    health: () => health,
  });
  const testMenu = new TestMenuService({ permissions });
  // 指令层的服务都声明成可选（方便单测），漏传只会在真机上回「没装配」；
  // `satisfies` 让漏传变成编译错误。班级库在 load() 里才有，之后再注入。
  const commandService: CommandService = new CommandService({
    permissions,
    joinAudit,
    memberChanges,
    configStore,
    joinApproval,
    joinSync,
    auditLog,
    joinRules,
    groupMessageMode,
    identityMap,
    display,
    userProfiles,
    classAliases,
    privateFaq,
    activity,
    activityCards,
    activityNotifications,
    activityStats: services.activityStats,
    activityExport: services.activityExport,
    scheduledAnnouncements,
    everyoneMention,
    shareLinks: api,
    polls,
    forms,
    feedback,
    notifications,
    exportService,
    blacklist,
    punishments,
    appeals,
    moderationNotifier,
    richMessages,
    cardSender: richMessages,
    diagnostics: { settings, writeQueue, migration: dependencies.migration },
    restart,
    stop,
    stopProcess,
    deploy: dependencies.deploy,
    install: dependencies.installer,
    migrate: dataMigration,
    privacy,
    adminApi: adminApi.link,
    health,
    platform,
    testMenu,
  } satisfies Record<Exclude<keyof CommandServiceOptions, "activityRoster">, unknown>);
  richMessages.setManualCommands(commandService.manualCommands());
  const interactionHandler = new CallbackRouter({
    api,
    sender: richMessages,
    renderers: commandService.callbackRenderers(),
    deciders: commandService.callbackDeciders(),
  });
  /**
   * 需要在系统里「主动推一下」才生效的热配置项（其余项都是读时取值，改完自然生效）：
   * 待审批申请的有效期（服务里存的是毫秒数）、展示时区（模块级设置）。
   */
  const applyHotSetting = (key: HotSettingKey): void => {
    if (key === "joinRequestTtlDays") {
      joinAudit.setPendingTtlMs(
        platform.get("joinRequestTtlDays") * 24 * 60 * 60 * 1_000,
      );
    }
    if (key === "displayTimezone") {
      const timezone = platform.get("displayTimezone");
      if (!setDisplayTimeZone(timezone)) {
        log.warn("invalid display timezone, keeping previous", { timezone });
      }
    }
  };
  platform.onChange(applyHotSetting);

  const load = async (): Promise<void> => {
    // 层 1：逐个模块隔离加载，失败的只标记降级、不中断启动
    const report = await health.loadAll();
    if (report.degraded.length > 0) {
      log.warn("modules degraded at startup", {
        modules: report.degraded.map((status) => status.key),
      });
    }
    // 平台配置刚从库里读出来：把「需要主动生效」的两项按覆盖值推一遍
    applyHotSetting("joinRequestTtlDays");
    applyHotSetting("displayTimezone");
    // 停机 / 静默状态（ADR-0070）：**只读**加载（自检也会跑 `load()`，ADR-0069 要求不写盘）
    stop.load();
    // ⚠️ 这里**不补超管默认订阅行**（ADR-0069）：补订阅是**写库**，而 `load()` 也会被
    // `node dist/main.js --check`（自检）与只读巡检跑到 —— 自检的语义是「这份构建能不能起来」
    // 的只读演练，不该顺手改持久化状态（真机踩过：一次自检给 `notification_subscriptions` 插 6 行）。
    // 补订阅由 `seedSuperAdminNotifications()` 负责，`main.ts` 在自检早退之后显式调用。
    // 班级库缺失时不抛错：班级类规则会自动退化为人工审核
    const roster = await MemberRoster.load(settings.classIndexFile);
    joinRules.setRoster(roster);
    userProfiles.setRoster(roster);
    classAliases.setRoster(roster);
    joinRules.setAliases(classAliases);
    // 活动卡片的「学院限制 / 年级限制」按钮需要班级库（缺省时对应按钮不生成）
    commandService.setActivityRoster(roster);
    await writeQueue.flush();
  };
  /**
   * 给现有全局超管补「超管专属话题默认开」的订阅行（**写库**，走写队列）。
   *
   * ADR-0069：它**不在 `load()` 里** —— `node dist/main.js --check`（自检）与只读巡检都要跑
   * `load()`，而自检是「这份构建能不能起来」的只读演练（真机踩过：一次自检给
   * `notification_subscriptions` 插了 6 行）。由 `main.ts` 在**自检早退之后**调用，
   * 并紧接着 `await runtime.flush()` 落库。
   *
   * 权限 / 通知模块没起来时跳过（不拦启动）；返回这次补了几行（幂等：已订或有退订墓碑的不种）。
   */
  const seedSuperAdminNotifications = (): number => {
    if (!health.isAllAvailable(["permissions", "notify"])) {
      return 0;
    }
    const seeded = notifications.seedSuperAdminDefaults(
      permissions.listSuperAdmins(),
    );
    if (seeded > 0) {
      log.info("seeded default notification subscriptions for super admins", {
        count: seeded,
      });
    }
    return seeded;
  };
  return {
    mode,
    api,
    health,
    platform,
    auditLog,
    joinAudit,
    joinSync,
    joinLists,
    joinReminder,
    memberChanges,
    ruleHistory,
    configStore,
    groupMessageMode,
    identityMap,
    publicProfiles,
    permissions,
    activity,
    activityCards,
    activityNotifications,
    userProfiles,
    classAliases,
    privateFaq,
    exportService,
    notifications,
    notifyTopics,
    scheduledAnnouncements,
    polls,
    forms,
    feedback,
    restart,
    stop,
    stopProcess,
    deploy: dependencies.deploy,
    installer: dependencies.installer,
    blacklist,
    punishments,
    appeals,
    moderationNotifier,
    shortCodes,
    display,
    writeQueue,
    commandService,
    richMessages,
    lineLists: services.lineLists,
    privacy,
    menuState,
    testMenu,
    seedSuperAdminNotifications,
    adminApiHost: adminApi.host,
    router: new EventRouter(
      messageGuard,
      // ADR-0074：群里只有本群审核员（120）及以上会被响应（成员消息只审不回），
      // 门槛判定必须在生产接线里显式传进去 —— 漏传会让「成员也能触发回复」悄悄回来。
      permissions,
      joinAudit,
      commandService,
      joinApproval,
      notifications,
      interactionHandler,
      publicProfiles,
    ),
    load,
    flush: async () => {
      await writeQueue.flush();
      await notifyTopics.flush();
      await activityNotifications.flush();
    },
  };
}

/**
 * 首次菜单推送的去重状态。
 *
 * 模式是**热配置**（`MENU_FIRST_PUSH` 可在 `/config` 改），所以返回的是
 * `HotFirstMenuPushState`：一份去重集合，当前模式只决定要不要落库；
 * `persistent` 但没有数据库时降级为内存记录（老行为）。
 */
function createFirstMenuPushState(
  mode: () => MenuFirstPushMode,
  repository: MenuDeliveryRepository | undefined,
  queue: WriteQueue,
): FirstMenuPushState {
  if (mode() === "persistent" && !repository) {
    log.warn(
      "MENU_FIRST_PUSH=persistent 但当前是纯内存数据库模式，降级为内存记录",
    );
  }
  return new HotFirstMenuPushState(mode, repository, queue);
}
