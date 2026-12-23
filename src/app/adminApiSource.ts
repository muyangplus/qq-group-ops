import { PrivateMenuService } from "../modules/guide/privateMenu.js";
import type { AppContext } from "./appContext.js";
import { createAdminApiBackend } from "../adminApi/backend.js";
import {
  loadAdminApiConfig,
  readAdminApiHotConfig,
  type AdminApiHotConfig,
} from "../adminApi/config.js";
import { createAdminApiEntities } from "../adminApi/entityRef.js";
import { AdminApiLinkService } from "../adminApi/loginLink.js";
import {
  captureRunningBuildInfo,
  runningCommit,
  runningVersionOf,
} from "../kernel/buildInfo.js";
import { HealthRegistry } from "../kernel/health.js";
import { createActivityShareLink } from "../modules/activity/activityShare.js";
import { applyActivitySetting } from "../modules/activity/activityCommands.js";
import {
  announceActivityFromAdmin,
  notifyCancelledFromAdmin,
} from "../modules/activity/activityLifecycleCommands.js";
import type { InstallerControl } from "../modules/ops/deployInstaller.js";
import type {
  AdminApiHostSource,
  AdminApiBuildIdentity,
  RuntimeDependencies,
} from "./runtimeTypes.js";
import type { Services } from "./services.js";

/** 比管理后端**晚创建**的两样东西：请求进来时才取。 */
export interface AdminApiLateBindings {
  commandContext: () => AppContext;
  health: () => HealthRegistry;
}

/** 管理 API 的两个出口：`/admin login` 的签发服务 + 同进程监听口的数据源。 */
export function createAdminApi(
  services: Services,
  dependencies: RuntimeDependencies,
  late: AdminApiLateBindings,
): { link: AdminApiLinkService; host: AdminApiHostSource | undefined } {
  const repositories = dependencies.repositories ?? {};
  const {
    api,
    writeQueue,
    platform,
    mode,
    auditLog,
    joinAudit,
    joinLists,
    joinRules,
    memberChanges,
    configStore,
    ruleHistory,
    messageGuard,
    identityMap,
    publicProfiles,
    shortCodes,
    permissions,
    activity,
    userProfiles,
    classAliases,
    privateFaq,
    forms,
    feedback,
    exportService,
    joinSync,
    notifyTopics,
    scheduledAnnouncements,
    notifications,
    blacklist,
    moderationNotifier,
    punishments,
    appeals,
    joinApproval,
    activityExport,
  } = services;
  // 管理后台登录令牌（E1-b）：配置没开或没有令牌仓储时 `enabled` 为 false，指令会明确说明
  const adminApiConfig = loadAdminApiConfig();
  // 会话 TTL / 令牌 TTL / 限流都是**热改项**：一律「用的时候取当前值」（ADR-0066）
  const adminApiHotConfig = (): AdminApiHotConfig =>
    readAdminApiHotConfig(platform);
  const adminApiLink = new AdminApiLinkService({
    tokens: repositories.adminTokens,
    config: adminApiConfig,
    permissions,
    tokenTtlMs: () => adminApiHotConfig().tokenTtlMs,
    groupLogin: () => adminApiHotConfig().groupLogin,
  });
  /**
   * 管理 API 的读 + 写后端（E1-d）：接的是**本进程**的服务图，不是另一套仓储连接。
   * 写端点因此与指令层走同一入口（审批走 `JoinApprovalService`、规则走
   * `GroupConfigStore.setOverride`、活动状态走 `ActivityService`），不存在两份内存态。
   * 配置没开时不构造（纯单测 / 未启用时零开销）。
   */
  const adminApiBackend = adminApiConfig.enabled
    ? createAdminApiBackend({
        permissions,
        auditLog,
        joinAudit,
        joinLists,
        joinRules,
        memberChanges,
        joinApproval,
        configStore,
        ruleHistory,
        messageGuard,
        activity,
        activityExport,
        // P2 写：改活动字段复用指令层 `/activity set` 的解析与连带效果（满员广播 / 变更私信）。
        // 指令服务在这之后才创建，所以这里用惰性闭包（端点被调用时它早就绪）。
        updateActivitySetting: async (activityId, field, value) => {
          const target = activity.getActivity(activityId);
          return target
            ? applyActivitySetting(
                late.commandContext(),
                target,
                field,
                value,
                true,
              )
            : { ok: false, text: "活动不存在。" };
        },
        announceActivity: (activityId, operatorId) =>
          announceActivityFromAdmin(late.commandContext(), activityId, operatorId),
        notifyActivityCancelled: (activityId) =>
          notifyCancelledFromAdmin(late.commandContext(), activityId),
        createActivityShareLink: (target) => createActivityShareLink(api, target),
        adminTokens: repositories.adminTokens,
        notificationSubscriptions: repositories.notificationSubscriptions,
        groupSettings: repositories.groupSettings,
        shortCodes,
        // 展示层（E2-e）：列表/选择器优先出群号与 QQ 号，其次短码，完整长码留给详情行。
        // 短码**只查不造** —— 列一页审计不该顺手给历史 actor 发码。
        entities: createAdminApiEntities({
          qqOf: (userId) => identityMap.getQq(userId),
          groupNumberOf: (groupId) => identityMap.getGroupNumber(groupId),
          shortCodeOf: (kind, targetId) =>
            shortCodes.existingCode(kind, targetId),
          nicknameOf: (userId) => publicProfiles.nicknameOf(userId),
          avatarUrlOf: (userId) => publicProfiles.avatarUrlOf(userId),
        }),
        tickTasks: dependencies.tickTasks,
        deploy: dependencies.deploy,
        installer: dependencies.installer,
        // 配置页（E2-f）：读写都走机器人 `/config` 用的那一套热改存储，不另造通路
        platform,
        // P1 只读补齐：处罚 / 黑名单 / 申诉 / 投递 / 运维状态（全部走各自领域服务）
        punishments,
        blacklist,
        appeals,
        userProfiles,
        notificationDeliveries: repositories.notificationDeliveries,
        notifications,
        // 健康表创建在管理后端之后（它引用几乎所有服务），只能惰性取
        health: () => late.health(),
        writeQueue,
        migration: dependencies.migration,
        mode,
        joinSync,
        exportService,
        // P2 写：申诉结论要私信申诉人（与指令层同一个 ModerationNotifier）
        moderationNotifier,
        // P2 写：话题门槛的读写都走 `/notify level` 同一份存储
        notifyTopics,
        // P2 写：别名表与 `/alias` 同一份数据
        classAliases,
        privateMenu: new PrivateMenuService({
          api,
          repository: repositories.groupSettings,
        }),
        // 私信问答：与 `/faq`、私信自动回复同一份数据
        privateFaq,
        forms,
        feedback,
        // P3 写：权限授予 / 撤销与 `/perm` 同一份数据（QQ号 / #短码 → openid 也要解析）
        identityMap,
        // 定时发言（本群群管 130）：与群里 `/announce` 同一个领域服务
        scheduledAnnouncements,
        // P3 读：身份映射只读展示直接从绑定表读（内存映射没有时间戳）
        identityBindings: repositories.identityBindings,
        database: dependencies.databaseDriver,
        migrationIssues: dependencies.migration?.issues.length,
      })
    : undefined;
  return {
    link: adminApiLink,
    host: adminApiBackend
      ? {
          config: adminApiConfig,
          hotConfig: adminApiHotConfig,
          tokens: repositories.adminTokens,
          databaseDriver: dependencies.databaseDriver ?? "memory",
          backend: adminApiBackend,
          buildIdentity: buildIdentityOf(dependencies.installer),
        }
      : undefined,
  };
}

/**
 * 构建自证（ADR-0065）：给同进程管理 API 的 `/healthz` 用。
 *
 * 版本 / 指纹 / commit 都在启动时固化（`runningVersionOf` / `captureRunningBuildInfo`）；
 * `applied*` 与可回滚版本来自包安装器的状态文件 —— 没装配安装器（纯单测 / 未接线）时省略。
 */
function buildIdentityOf(
  installer: InstallerControl | undefined,
): AdminApiBuildIdentity {
  const buildInfo = captureRunningBuildInfo();
  const commit = runningCommit();
  const applied = installer?.appliedVersion();
  const target = installer?.rollbackTarget();
  return {
    version: runningVersionOf(),
    ...(buildInfo?.distFingerprint !== undefined
      ? { distFingerprint: buildInfo.distFingerprint }
      : {}),
    ...(commit !== undefined ? { buildInfoCommit: commit } : {}),
    ...(applied !== undefined && applied.length > 0
      ? { appliedVersion: applied }
      : {}),
    ...(target !== undefined ? { rollbackVersion: target.version } : {}),
  };
}
