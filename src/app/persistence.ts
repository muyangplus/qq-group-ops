import { formatError } from "../kernel/errors.js";
import type { Settings } from "../kernel/config.js";
import { getLogger } from "../kernel/logger.js";
import {
  SqlActivityDetailsRepository,
  type ActivityDetailsRepository,
} from "../modules/activity/activityDetailsRepository.js";
import {
  SqlActivityGroupRepository,
  type ActivityGroupRepository,
} from "../modules/activity/activityGroupRepository.js";
import {
  SqlActivityRepository,
  type ActivityRepository,
} from "../modules/activity/activityRepository.js";
import {
  SqlActivitySettingsRepository,
  type ActivitySettingsRepository,
} from "../modules/activity/activitySettingsRepository.js";
import {
  SqlActivitySubscriptionRepository,
  type ActivitySubscriptionRepository,
} from "../modules/activity/activitySubscriptionRepository.js";
import {
  SqlActivityNotificationRepository,
  type ActivityNotificationRepository,
} from "../modules/activity/activityNotificationRepository.js";
import {
  SqlActivityAnswerRepository,
  type ActivityAnswerRepository,
} from "../modules/activity/activityAnswerRepository.js";
import {
  SqlActivityWaitlistRepository,
  type ActivityWaitlistRepository,
} from "../modules/activity/activityWaitlistRepository.js";
import {
  SqlAuditRepository,
  type AuditRepository,
} from "../modules/audit/auditRepository.js";
import {
  SqlBlacklistRepository,
  type BlacklistRepository,
} from "../modules/blacklist/blacklistRepository.js";
import {
  SqlPunishmentRepository,
  type PunishmentRepository,
} from "../modules/sanctions/punishmentRepository.js";
import {
  SqlAppealRepository,
  type AppealRepository,
} from "../modules/sanctions/appealRepository.js";
import {
  SqlGroupConfigRepository,
  type GroupConfigRepository,
} from "../modules/rules/groupConfigRepository.js";
import {
  SqlGroupSettingsRepository,
  type GroupSettingsRepository,
} from "../modules/rules/groupSettingsRepository.js";
import {
  SqlPlatformSettingsRepository,
  type PlatformSettingsRepository,
} from "../modules/settings/platformSettingsRepository.js";
import {
  SqlPollRepository,
  type PollRepository,
} from "../modules/polls/pollRepository.js";
import {
  SqlFormRepository,
  type FormRepository,
} from "../modules/forms/formRepository.js";
import {
  SqlFeedbackRepository,
  type FeedbackRepository,
} from "../modules/feedback/feedbackRepository.js";
import {
  SqlJoinListRepository,
  type JoinListRepository,
} from "../modules/join/joinListRepository.js";
import {
  SqlMemberChangeRepository,
  type MemberChangeRepository,
} from "../modules/join/memberChangeRepository.js";
import {
  type RuleChangeRepository,
  SqlRuleChangeRepository,
} from "../modules/rules/ruleChangeRepository.js";
import {
  SqlPrivacyRepository,
  type PrivacyRepository,
} from "../modules/privacy/privacyRepository.js";
import {
  SqlAdminTokenRepository,
  type AdminTokenRepository,
} from "../adminApi/adminTokenRepository.js";
import {
  SqlGroupMessageModeRepository,
  type GroupMessageModeRepository,
} from "../modules/rules/groupMessageModeRepository.js";
import {
  SqlIdentityBindingRepository,
  type IdentityBindingRepository,
} from "../modules/identity/identityBindingRepository.js";
import {
  SqlJoinRequestRepository,
  type JoinRequestRepository,
} from "../modules/join/joinRequestRepository.js";
import {
  SqlMenuDeliveryRepository,
  type MenuDeliveryRepository,
} from "../modules/guide/menuDeliveryRepository.js";
import {
  SqlPrivateFaqRepository,
  type PrivateFaqRepository,
} from "../modules/faq/faqRepository.js";
import { migrate, type MigrationResult } from "../infra/db/migrate.js";
import {
  SqlNotificationDeliveryRepository,
  SqlNotificationSubscriptionRepository,
  type NotificationDeliveryRepository,
  type NotificationSubscriptionRepository,
} from "../modules/notifications/notificationRepository.js";
import {
  SqlPermissionRepository,
  type PermissionRepository,
} from "../modules/permissions/permissionRepository.js";
import { PgQueryable, type PgPoolLike } from "../infra/db/pgQueryable.js";
import type { Queryable } from "../infra/db/queryable.js";
import {
  SqlShortCodeRepository,
  type ShortCodeRepository,
} from "../modules/identity/shortCodeRepository.js";
import {
  SqlPublicProfileRepository,
  type PublicProfileRepository,
} from "../modules/identity/publicProfileRepository.js";
import {
  SqlUserProfileRepository,
  type UserProfileRepository,
} from "../modules/profile/userProfileRepository.js";
import {
  SqlClassAliasRepository,
  type ClassAliasRepository,
} from "../modules/profile/classAliasRepository.js";
import { openSqliteDatabase } from "../infra/db/sqliteDatabase.js";
import { SqliteQueryable } from "../infra/db/sqliteQueryable.js";

const log = getLogger("persistence");

export interface PersistencePool extends PgPoolLike {
  end(): Promise<void>;
  on?(event: "error", listener: (error: Error) => void): unknown;
}

/**
 * 连上数据库后的完整产物：**全套仓储** + 驱动信息 + 启动期迁移结果 + 关闭句柄。
 *
 * 仓储部分直接继承 `RepositorySet`（装配的唯一出处）：以前这里把 26 个仓储又抄了一遍，
 * 抄漏了 `privacy` —— 于是 `main.ts` 按类型逐个列举时也就理直气壮地漏了它，
 * 真机上 `/data` 报「未装配」。**别再抄第二遍**。
 */
export interface Persistence extends RepositorySet {
  driver: "sqlite" | "postgres";
  /** 启动期迁移里的非致命问题（补列 / 数据归一化失败）：由运行时展示给超管。 */
  migration: MigrationResult;
  close(): Promise<void>;
}

export interface PersistenceOptions {
  /** 仅测试使用：注入 PostgreSQL 连接池。 */
  createPool?: (
    connectionString: string,
  ) => PersistencePool | Promise<PersistencePool>;
}

/**
 * 连接数据库并执行迁移。
 *
 * 默认使用 SQLite 文件；`DATABASE_URL` 为 `postgres://` 时使用 PostgreSQL；
 * 显式配置为 `memory` 时返回 `undefined`，运行时退化为纯内存模式。
 * 数据库无法打开或迁移失败时抛错，避免“以为持久化了其实没有”的静默降级。
 */
export async function connectPersistence(
  settings: Settings,
  options: PersistenceOptions = {},
): Promise<Persistence | undefined> {
  const target = settings.databaseTarget;

  if (target.driver === "memory") {
    log.warn("内存模式：所有状态只保存在内存中，进程重启后会丢失。");
    return undefined;
  }

  if (target.driver === "sqlite") {
    const db = await openSqliteDatabase(target.path).catch((error: unknown) => {
      throw new Error(
        `无法打开 SQLite 数据库（${target.path}）：${formatError(error)}`,
      );
    });
    const queryable = new SqliteQueryable(db);
    let migration: MigrationResult;
    try {
      migration = await migrate(queryable);
    } catch (error) {
      db.close();
      throw new Error(
        `无法初始化 SQLite schema（${target.path}）：${formatError(error)}`,
      );
    }
    logMigrationIssues(migration, target.path);
    log.info("sqlite database ready", { path: target.path });
    return {
      driver: "sqlite",
      migration,
      ...createRepositories(queryable),
      close: async () => {
        db.close();
      },
    };
  }

  const createPool = options.createPool ?? createPgPool;
  const pool = await createPool(target.url);
  pool.on?.("error", (error) => {
    log.error("postgres pool error", { error: error.message });
  });

  const db = new PgQueryable(pool);
  let migration: MigrationResult;
  try {
    migration = await migrate(db);
  } catch (error) {
    await pool.end().catch(() => undefined);
    throw new Error(
      "无法连接或初始化 PostgreSQL：" +
        `${formatError(error)}\n` +
        "请确认数据库已启动（pnpm db:up），" +
        "或在 .env 中清空 DATABASE_URL 以使用默认的 SQLite。",
    );
  }
  logMigrationIssues(migration, "postgres");

  log.info("postgres database ready");
  return {
    driver: "postgres",
    migration,
    ...createRepositories(db),
    close: async () => {
      await pool.end();
    },
  };
}

/**
 * 仓储集合（**装配的唯一出处**）。
 *
 * 别在别处逐个 `new SqlXxxRepository(...)`：主进程与测试历史上都这么干过，结果各漏了几个
 * （`privacy` / `adminTokens` 漏在 `main.ts`，测试替身还漏了 `platformSettings` /
 * `blacklist` / `punishments` / `appeals` / `menuDeliveries`），现象是「指令明明实现了却报未装配」。
 * 新增仓储时只改这里，然后 `pnpm typecheck` 会把所有该跟着改的地方指出来。
 */
export interface RepositorySet {
  audit: AuditRepository;
  joinRequests: JoinRequestRepository;
  groupConfigs: GroupConfigRepository;
  groupSettings: GroupSettingsRepository;
  platformSettings: PlatformSettingsRepository;
  identityBindings: IdentityBindingRepository;
  /** QQ 昵称与头像（只给管理后台展示）。 */
  publicProfiles: PublicProfileRepository;
  groupMessageModes: GroupMessageModeRepository;
  permissions: PermissionRepository;
  activities: ActivityRepository;
  activityWaitlist: ActivityWaitlistRepository;
  activityAnswers: ActivityAnswerRepository;
  activitySettings: ActivitySettingsRepository;
  activitySubscriptions: ActivitySubscriptionRepository;
  activityNotifications: ActivityNotificationRepository;
  /** 活动绑定群（§B4）。 */
  activityGroups: ActivityGroupRepository;
  notificationSubscriptions: NotificationSubscriptionRepository;
  notificationDeliveries: NotificationDeliveryRepository;
  /** §A5 黑名单（本群 / 全局）。 */
  blacklist: BlacklistRepository;
  /** §B7 处罚记录。 */
  punishments: PunishmentRepository;
  /** §B8 申诉记录。 */
  appeals: AppealRepository;
  shortCodes: ShortCodeRepository;
  userProfiles: UserProfileRepository;
  classAliases: ClassAliasRepository;
  /** 私信常见问答。 */
  privateFaqs: PrivateFaqRepository;
  activityDetails: ActivityDetailsRepository;
  menuDeliveries: MenuDeliveryRepository;
  /** 各群的入群名单。 */
  joinLists: JoinListRepository;
  /** 群成员进出记录。 */
  memberChanges: MemberChangeRepository;
  ruleChanges: RuleChangeRepository;
  /** 群投票与选票。 */
  polls: PollRepository;
  /** 信息收集表与填写内容。 */
  forms: FormRepository;
  /** 举报和意见。 */
  feedback: FeedbackRepository;
  /** 个人数据匿名化 / 导出（D7）：按表改写，不是普通仓储。 */
  privacy: PrivacyRepository;
  /** 管理 API 的一次性登录令牌（E1）。 */
  adminTokens: AdminTokenRepository;
}

/** 用同一个 `Queryable` 装出全套仓储（主进程与测试共用这一处）。 */
export function createRepositories(db: Queryable): RepositorySet {
  return {
    audit: new SqlAuditRepository(db),
    joinRequests: new SqlJoinRequestRepository(db),
    groupConfigs: new SqlGroupConfigRepository(db),
    groupSettings: new SqlGroupSettingsRepository(db),
    platformSettings: new SqlPlatformSettingsRepository(db),
    identityBindings: new SqlIdentityBindingRepository(db),
    publicProfiles: new SqlPublicProfileRepository(db),
    groupMessageModes: new SqlGroupMessageModeRepository(db),
    permissions: new SqlPermissionRepository(db),
    activities: new SqlActivityRepository(db),
    activityWaitlist: new SqlActivityWaitlistRepository(db),
    activityAnswers: new SqlActivityAnswerRepository(db),
    activitySettings: new SqlActivitySettingsRepository(db),
    activitySubscriptions: new SqlActivitySubscriptionRepository(db),
    activityNotifications: new SqlActivityNotificationRepository(db),
    activityGroups: new SqlActivityGroupRepository(db),
    activityDetails: new SqlActivityDetailsRepository(db),
    notificationSubscriptions: new SqlNotificationSubscriptionRepository(db),
    notificationDeliveries: new SqlNotificationDeliveryRepository(db),
    blacklist: new SqlBlacklistRepository(db),
    punishments: new SqlPunishmentRepository(db),
    appeals: new SqlAppealRepository(db),
    shortCodes: new SqlShortCodeRepository(db),
    userProfiles: new SqlUserProfileRepository(db),
    classAliases: new SqlClassAliasRepository(db),
    privateFaqs: new SqlPrivateFaqRepository(db),
    menuDeliveries: new SqlMenuDeliveryRepository(db),
    joinLists: new SqlJoinListRepository(db),
    memberChanges: new SqlMemberChangeRepository(db),
    ruleChanges: new SqlRuleChangeRepository(db),
    polls: new SqlPollRepository(db),
    forms: new SqlFormRepository(db),
    feedback: new SqlFeedbackRepository(db),
    privacy: new SqlPrivacyRepository(db),
    adminTokens: new SqlAdminTokenRepository(db),
  };
}

async function createPgPool(connectionString: string): Promise<PersistencePool> {
  let Pool: typeof import("pg").Pool;
  try {
    ({ Pool } = await import("pg"));
  } catch (error) {
    throw new Error("PostgreSQL 支持需要安装 pg 依赖：pnpm add pg", {
      cause: error,
    });
  }
  const pool = new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 10_000,
  });
  return pool as unknown as PersistencePool;
}


/**
 * 迁移里的非致命问题：记日志、不拦启动（业务侧会跳过读不出来的数据）。
 *
 * 这里只保证「不静默」；给超管的可见性（启动报告卡 / `/status proc`）由运行时那侧负责。
 */
function logMigrationIssues(result: MigrationResult, target: string): void {
  for (const issue of result.issues) {
    log.error("database migration step failed", {
      target,
      step: issue.step,
      error: issue.error,
    });
  }
}
