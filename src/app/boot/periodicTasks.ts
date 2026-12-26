import { randomUUID } from "node:crypto";

import { formatError } from "../../kernel/errors.js";
import { AuditStatus } from "../../kernel/enums.js";
import { EXPIRY_ACTOR_ID } from "../../modules/join/joinAudit.js";
import { rawMessageDaysResolver } from "../../modules/privacy/excerptRetention.js";
import type { DatabaseTarget } from "../../kernel/config.js";
import { getLogger } from "../../kernel/logger.js";
import type { Runtime } from "../runtimeTypes.js";
import { ActivityReminderService } from "../../modules/activity/activityReminder.js";
import { ActivityStartReminderService } from "../../modules/activity/activityStartReminder.js";
import { AppealWatcher } from "../../modules/sanctions/appealWatcher.js";
import {
  RetentionService,
  DEFAULT_RETENTION_INTERVAL_MS,
} from "../../modules/privacy/retention.js";
import {
  BACKUP_CHECK_INTERVAL_MS,
  ScheduledBackupService,
} from "../../modules/ops/scheduledBackup.js";
import { RELEASE_CHECK_INTERVAL_MS } from "../../modules/ops/releasePuller.js";
import { DigestService } from "../../modules/digest/digest.js";
import { deliverCard } from "./deliverCard.js";
import { removeExpiredPermissions } from "./permissionExpiry.js";
import { WriteFailureAlert } from "./writeFailureAlert.js";
import { TickScheduler } from "../../kernel/tickScheduler.js";
import type { Deployment } from "./deployment.js";

const log = getLogger("main");

/** 建好调度器并注册全部周期任务（还没开始跑：由入口决定何时 `runOnce` / `start`）。 */
export function createPeriodicTasks(
  runtime: Runtime,
  deployment: Deployment,
  databaseTarget: DatabaseTarget,
): TickScheduler {
  const retention = new RetentionService(
    runtime.auditLog,
    runtime.joinAudit,
    {
      // 保留期是热配置：每次运行都取当前值
      auditLogRetentionDays: () =>
        runtime.platform.get("auditLogRetentionDays"),
      // 已审批入群申请跟审计记录同期保留（同一个保留期参数是有意的：`joinRequestTtlDays` 管的是
      // **待审批**的过期，不是历史记录的清理期限）
      joinRequestRetentionDays: () =>
        runtime.platform.get("auditLogRetentionDays"),
      // 原文保留期按**群**算：群（或全局默认规则）显式设过就用群值，否则用平台默认值
      rawMessageDaysFor: rawMessageDaysResolver(
        runtime.configStore,
        runtime.platform,
      ),
    },
    runtime.notifications,
    runtime.activityNotifications,
    runtime.punishments,
    runtime.appeals,
    runtime.publicProfiles,
    runtime.polls,
    runtime.memberChanges,
    runtime.forms,
    runtime.feedback,
    runtime.ruleHistory,
  );

  // C3 活动定时提醒：每轮扫描 `activity_settings.remindAt`，到点在所有绑定群广播一次
  const activityReminder = new ActivityReminderService({
    activity: runtime.activity,
    notifications: runtime.activityNotifications,
  });

  // 活动开始前私信已报名的人（ADR-0098）；每个活动单独开，默认不提醒
  const activityStartReminder = new ActivityStartReminderService({
    activity: runtime.activity,
    notifications: runtime.activityNotifications,
    groupLabel: ({ groupId, groupNumber }) =>
      groupNumber || runtime.display.group(groupId),
    canSend: () => !runtime.stop.silenced(),
  });

  // §B8 申诉值班轮转：超时未处理的申诉转给下一位审核员（管理员本来就全通知）
  const appealWatcher = new AppealWatcher(
    runtime.moderationNotifier,
    runtime.appeals,
    runtime.punishments,
  );

  // 统一计时：全项目只跑一个定时器（`SCAN_INTERVAL_MS`，0 = 关闭所有周期任务）；
  // 各任务只声明自己的最小间隔，是否到点由调度器判断。
  // 扫描周期是热配置：每轮节拍按当前值排；改完立刻按新节拍重启定时器
  const scheduler = new TickScheduler({
    intervalMs: () => runtime.platform.get("scanIntervalMs"),
  });
  runtime.platform.onChange((key) => {
    if (key === "scanIntervalMs") {
      scheduler.restart();
    }
  });
  /**
   * 停机静默（ADR-0070）期间**会发消息**的周期任务一律不跑：定时发言 / 活动提醒 / 申诉轮转 /
   * 入群对账。清理类（保留期清理）与运维类（部署监测 / 包安装器）继续跑 —— 它们不发用户消息，
   * 停掉反而有害（该清的隐私数据要清、部署要能落地）。
   */
  const notSilenced = (): boolean => !runtime.stop.silenced();
  scheduler.register({
    name: "retention",
    minIntervalMs: DEFAULT_RETENTION_INTERVAL_MS,
    enabled: () =>
      runtime.health.isAllAvailable(["audit", "join", "notify", "sanction"]),
    run: async () => {
      await retention.runOnce();
    },
  });
  scheduler.register({
    name: "activity-reminder",
    enabled: () => notSilenced() && runtime.health.isAvailable("activity"),
    run: async () => {
      await activityReminder.runOnce();
    },
  });
  scheduler.register({
    name: "activity-start-reminder",
    // 没加载好时不知道谁已经提醒过，不能发
    enabled: () => notSilenced() && runtime.health.isAvailable("activity"),
    run: () => activityStartReminder.scan(),
  });
  scheduler.register({
    name: "appeal-watcher",
    // 启动时不扫（与旧行为一致：首次派发在 notifyAppeal 里完成）
    runOnStart: false,
    enabled: () => notSilenced() && runtime.health.isAvailable("sanction"),
    run: async () => {
      await appealWatcher.runOnce();
    },
  });
  // 待审批申请 TTL：纯内存检查，每轮都跑（过期申请立刻从 /pending 消失）
  scheduler.register({
    name: "join-pending-ttl",
    enabled: () => runtime.health.isAvailable("join"),
    run: () => {
      runtime.joinAudit.expireStalePending();
    },
  });
  // 到期的入群名单：不发消息，静默期间也照删
  scheduler.register({
    name: "join-list-expiry",
    enabled: () => runtime.health.isAvailable("join"),
    run: async () => {
      for (const { groupId, total } of runtime.joinLists.removeExpired()) {
        runtime.auditLog.append({
          recordId: randomUUID(),
          groupId,
          actorId: EXPIRY_ACTOR_ID,
          action: "expire_join_list",
          status: AuditStatus.Executed,
          reason: `到期自动删除，共 ${total} 人`,
          createdAt: new Date(),
        });
      }
    },
  });
  // 到期的黑名单和群内权限（ADR-0103）：到点就已经失效，这里只是删记录、解除 QQ 官方拉黑、写审计。
  // 不给任何人发消息，所以静默期间也跑
  scheduler.register({
    name: "blacklist-expiry",
    enabled: () => runtime.health.isAvailable("blacklist"),
    run: async () => {
      await runtime.blacklist.liftExpired();
    },
  });
  scheduler.register({
    name: "permission-expiry",
    enabled: () => runtime.health.isAvailable("permissions"),
    run: () => {
      removeExpiredPermissions(runtime.permissions, runtime.auditLog);
    },
  });
  scheduler.register({
    name: "deploy-watcher",
    minIntervalMs: () => runtime.platform.get("deployCheckIntervalMs"),
    run: async () => {
      await deployment.watcher.runOnce();
    },
  });
  // 包安装器（ADR-0065）：扫 `incoming/` 的 `deploy-*.json` 标记 + `.tgz`。
  // 与部署监测同一条节拍（同一个 `TickScheduler`）；没开管理 API 也能用（不依赖后台）。
  scheduler.register({
    name: "deploy-installer",
    minIntervalMs: () => runtime.platform.get("deployCheckIntervalMs"),
    run: async () => {
      await deployment.installer.runOnce();
    },
  });
  // 自己下载新版本（ADR-0114）：下载可能要几分钟，不等它，免得挡住同一轮里后面的任务
  scheduler.register({
    name: "release-puller",
    minIntervalMs: RELEASE_CHECK_INTERVAL_MS,
    enabled: () => runtime.platform.get("pullReleases"),
    run: () => {
      void deployment.puller.runOnce().catch((error: unknown) => {
        log.warn("release check failed", { error: formatError(error) });
      });
    },
  });
  // 数据库定时备份（ADR-0083，仅 SQLite）：是否到期由服务按磁盘上最新一份判断
  const backup = new ScheduledBackupService({
    target: databaseTarget,
    intervalHours: () => runtime.platform.get("dbBackupIntervalHours"),
    keep: () => runtime.platform.get("dbBackupKeep"),
  });
  scheduler.register({
    name: "db-backup",
    minIntervalMs: BACKUP_CHECK_INTERVAL_MS,
    // 启动时不备：别和首次启动的其它工作抢，反复崩溃重启时也不会每次都写盘
    runOnStart: false,
    enabled: () => backup.enabled(),
    run: async () => {
      await backup.runOnce();
    },
  });
  // 入群申请**对账**：按群拉一次官方待审批列表，把「官方已不再返回」的本地待审批
  // 标记过期 —— 别人在群管理后台 / 其它机器人处理掉的申请不会一直挂在 /pending 里
  // （真机报过：点「通过」收到 `400 申请已经被处理`，那条却没被自动删除）。
  // 同时补齐事件丢失 / 离线期间的申请，和实时申请一样按规则处理。
  scheduler.register({
    name: "join-reconcile",
    minIntervalMs: () => runtime.platform.get("joinSyncIntervalMs"),
    enabled: () =>
      notSilenced() &&
      runtime.platform.get("joinSyncIntervalMs") > 0 &&
      runtime.health.isAvailable("join"),
    run: async () => {
      // 没绑过群号、但有待审批申请的群也要对账
      const groupIds = new Set([
        ...runtime.identityMap.listGroups().map((group) => group.officialId),
        ...runtime.joinAudit.listPending().map((request) => request.groupId),
      ]);
      for (const groupId of groupIds) {
        try {
          await runtime.joinSync.syncGroup(groupId);
        } catch (error) {
          // 单群失败（限流 / 未开审核 / 网络）不打断其它群，也不刷 error
          log.debug("join reconcile skipped", {
            groupId,
            error: formatError(error),
          });
        }
      }
    },
  });
  // 入群申请超时提醒：各群自己开，默认关
  scheduler.register({
    name: "join-reminder",
    enabled: () =>
      notSilenced() && runtime.health.isAllAvailable(["join", "notify"]),
    run: async () => {
      await runtime.joinReminder.runOnce();
    },
  });
  // 每日 / 每周小结：没人订阅就什么都不发；是否到点由服务按展示时区判断
  const digest = new DigestService({
    notifications: runtime.notifications,
    joinAudit: runtime.joinAudit,
    appeals: runtime.appeals,
    punishments: runtime.punishments,
    activity: runtime.activity,
    display: runtime.display,
    hour: () => runtime.platform.get("digestHour"),
  });
  scheduler.register({
    name: "digest",
    enabled: () =>
      notSilenced() &&
      runtime.health.isAllAvailable(["join", "sanction", "activity", "notify"]),
    run: async () => {
      await digest.runOnce();
    },
  });
  // 定时发言（TODO §5「已发版」；口径 ADR-0062）：总开关关着就整条跳过（任务保留，只是不触发）；
  // 精度 = 扫描周期（最小 1 分钟），够 cron 的分钟粒度用。
  scheduler.register({
    name: "scheduled-announce",
    enabled: () =>
      notSilenced() && runtime.platform.get("scheduledAnnounceEnabled"),
    run: async () => {
      await runtime.scheduledAnnouncements.runOnce();
    },
  });
  // 群投票：到期自动结束并公布结果；静默期间不发，恢复后补上
  scheduler.register({
    name: "poll-deadline",
    enabled: () => notSilenced() && runtime.health.isAvailable("poll"),
    run: async () => {
      await runtime.polls.runOnce();
    },
  });
  const writeFailures = new WriteFailureAlert(runtime.writeQueue, (card) =>
    deliverCard(
      runtime,
      runtime.notifications.topicSubscribers("startup"),
      card,
      "write failure alert not delivered",
    ),
  );
  scheduler.register({
    name: "write-failure-alert",
    enabled: () =>
      notSilenced() && runtime.health.isAllAvailable(["notify", "permissions"]),
    run: (now) => writeFailures.runOnce(now),
  });
  return scheduler;
}
