import { DEFAULT_DISPLAY_TIME_ZONE } from "./timeFormat.js";

export const DEFAULT_SQLITE_PATH = "data/qq-group-ops.db";
export const DEFAULT_BOT_CACHE_FILE = "data/qq-bot-cache.json";
export const DEFAULT_CLASS_INDEX_FILE = "data/class-index.json";
/**
 * 统计图片字体下载地址（`ACTIVITY_STATS_FONT_URL`）。
 *
 * 指向 Noto Sans SC 官方发布地址（钉在一个版本上，内容不变才能核对）；系统已有中文字体
 * （Windows 雅黑 / Linux Noto）时根本不会用到它。失败只影响统计图片（降级为文字统计卡）。
 *
 * 用这个地址时会按「下载镜像」设置挑线路（ADR-0113）；改成别的地址就只从那个地址下。
 */
export const DEFAULT_ACTIVITY_STATS_FONT_URL =
  "https://raw.githubusercontent.com/notofonts/noto-cjk/Sans2.004/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf";

/** 1.6.0 及以前的默认地址，内容和现在的一样；库里或 `.env` 里还存着它的，仍按默认地址处理。 */
export const LEGACY_ACTIVITY_STATS_FONT_URL =
  "https://github.com/notofonts/noto-cjk/raw/main/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf";

/** 下载镜像（`downloadMirror`）的默认值：自动挑最快的。 */
export const DEFAULT_DOWNLOAD_MIRROR = "auto";

/**
 * **热改项的「内置默认值」**（ADR-0066）。
 *
 * 这些项以前是「`.env` 提供默认值」，现在默认值固定在代码里，`.env` 里写了它们
 * 只在**启动时导入库一次**（`src/modules/settings/settingsImport.ts`）—— 改运行行为请用
 * `/config`（私信）或管理后台「配置」页，改完立即生效、不用重启。
 *
 * 值必须与 `.env.example` 里历史上的默认值一致（否则升级时行为会漂移）。
 */
export const DEFAULT_RAW_MESSAGE_RETENTION_DAYS = 0;
export const DEFAULT_AUDIT_LOG_RETENTION_DAYS = 180;
export const DEFAULT_JOIN_REQUEST_TTL_DAYS = 7;
export const DEFAULT_ACTIVITY_NOTIFY_DAILY_LIMIT = 3;
export const DEFAULT_ACTIVITY_NOTIFY_RATE_PER_SECOND = 5;
export const DEFAULT_APPEAL_HOLD_MINUTES = 15;
export const DEFAULT_SCAN_INTERVAL_MS = 60_000;
export const DEFAULT_AUTO_RESTART_ON_DEPLOY = true;
export const DEFAULT_DEPLOY_RESTART_DELAY_MINUTES = 10;
export const DEFAULT_DEPLOY_CHECK_INTERVAL_MS = 60_000;
export const DEFAULT_PULL_RELEASES = false;
export const DEFAULT_JOIN_SYNC_INTERVAL_MS = 600_000;
export const DEFAULT_SCHEDULED_ANNOUNCE_ENABLED = false;
export const DEFAULT_SCHEDULED_ANNOUNCE_HOURLY_LIMIT = 6;
export const DEFAULT_MENTION_EVERYONE_ENABLED = false;
/** SQLite 定时备份：默认每天一份。 */
export const DEFAULT_DB_BACKUP_INTERVAL_HOURS = 24;
/** SQLite 定时备份：默认留最近 7 份。 */
export const DEFAULT_DB_BACKUP_KEEP = 7;
/** 加好友、进群后的使用引导：会主动发私信，默认关。 */
export const DEFAULT_NEWCOMER_GUIDE_ENABLED = false;
/** 每日 / 每周小结：默认早上 9 点发。 */
export const DEFAULT_DIGEST_HOUR = 9;
/** 管理后台三项（也在热改项里，见 `src/adminApi/config.ts`）。 */
export const DEFAULT_ADMIN_API_SESSION_TTL_MINUTES = 720;
export const DEFAULT_ADMIN_API_TOKEN_TTL_MINUTES = 10;
export const DEFAULT_ADMIN_API_RATE_LIMIT_PER_MINUTE = 60;
export const DEFAULT_ADMIN_API_GROUP_LOGIN = true;

export type DatabaseTarget =
  | { driver: "sqlite"; path: string }
  | { driver: "postgres"; url: string }
  | { driver: "memory" };

export interface Settings {
  qqBotAppId: string;
  qqBotClientSecret: string;
  /** 事件通道：websocket（默认）或 webhook（§D5）。 */
  eventMode: EventMode;
  /** webhook 监听端口（`WEBHOOK_PORT`，默认 3000；通常由反向代理转发到 443）。 */
  webhookPort: number;
  /** webhook 监听地址（`WEBHOOK_HOST`，默认 127.0.0.1，只给本机反代访问）。 */
  webhookHost: string;
  /** webhook 回调路径（`WEBHOOK_PATH`，默认 `/webhook/qq`，需与后台填写一致）。 */
  webhookPath: string;
  /** webhook 回调密钥（`WEBHOOK_SECRET`）；缺省回落到机器人密钥。 */
  webhookSecret: string;
  qqBotToken: string;
  qqBotSandbox: boolean;
  /** access token / 网关地址缓存文件；空字符串表示只用内存缓存。 */
  qqBotCacheFile: string;
  /** 班级库索引（由 pnpm class:index 生成）；缺失时班级类入群规则退化为人工审核。 */
  classIndexFile: string;
  /** 原始 DATABASE_URL，仅用于日志与诊断。 */
  databaseUrl: string;
  /** 解析后的数据库目标；默认 SQLite 文件。 */
  databaseTarget: DatabaseTarget;
  adminUserIds: readonly string[];
  logLevel: string;
  logFile: string;
  logConsole: boolean;
  logColor: string;
  rawMessageRetentionDays: number;
  auditLogRetentionDays: number;
  /**
   * 展示时区（卡片时间 + 日志时间）：`TZ`，默认 `Asia/Shanghai`（UTC+8）。
   *
   * ⚠️ 这一项**仍然**从 `.env` 读启动默认值（日志时间在连库之前就要用），
   * 同时也可以被 `/config set displayTimezone` 覆盖（见 ADR-0066）。
   */
  displayTimezone: string;
  /** 私信首次交互主菜单的记录方式（默认入库；`pnpm dev` 首次在本地库上启动时会导入 `memory`）。 */
  menuFirstPush: MenuFirstPushMode;
  /** 待审批入群申请的有效期（天）；0 表示不自动过期（默认 7）。 */
  joinRequestTtlDays: number;
  /**
   * 活动通知每人每日上限（默认 3）。
   *
   * `0` = 不限制；非负整数。官方主动私信有「单用户每天 1000 条、单关系 20 qpm」
   * 的额度，封顶是为了避免活动集中变更时把额度打满、后续通知全部失败。
   */
  activityNotifyDailyLimit: number;
  /**
   * 活动通知的令牌桶速率（默认 5 条/秒）。
   *
   * `0` = 不限制；桶容量取 `ceil(速率)`，桶空时**等待**下一个令牌（不丢通知）。
   * 官方主动私信同样有 qps 限制，这里是推送侧自己的平滑。
   */
  activityNotifyRatePerSecond: number;
  /**
   * 申诉「值班」单人持有时间（分钟，默认 15）。
   *
   * 申诉默认通知**所有管理员**，审核员之间**轮单**（一次只通知一位）；
   * 超过这个时间仍未处理，自动转给下一位审核员；`0` = 不自动转派（只通知第一位）。
   */
  appealHoldMinutes: number;
  /**
   * **统一扫描周期**（默认 60000）。
   *
   * 全项目只跑一个定时器：保留清理 / 活动提醒 / 申诉轮转 / 待审批 TTL / 部署监测都由它驱动。
   * `0` = 关闭**所有**周期任务（统一总开关）。
   */
  scanIntervalMs: number;
  /**
   * 部署监测：检测到磁盘上的版本变化后，是否自动重启（默认开）。
   *
   * 流程：检测到磁盘版本变化 → 私信全部全局超管「计划 N 分钟后自动重启」+
   * 「取消自动重启 / 立即重启」按钮；到期没人取消就走自我重启。
   */
  autoRestartOnDeploy: boolean;
  /** 部署监测的宽限期（默认 10 分钟；`0` = 立即重启）。 */
  deployRestartDelayMinutes: number;
  /** 部署监测的扫描间隔（默认 60000；`0` = 关闭监测）。 */
  deployCheckIntervalMs: number;
  /** 自己从 GitHub Release 下载新版本的安装包（ADR-0114；热改项）。 */
  pullReleases: boolean;
  /**
   * 入群申请**对账**周期（默认 600000 = 10 分钟；`0` = 关闭）。
   *
   * 周期任务会按绑定群拉一次官方待审批列表，把「官方已经不再返回」的本地待审批标记过期 ——
   * 别人在群管理后台 / 其它机器人处理掉的申请不会一直挂在 `/pending` 里
   * （真机报过：点「通过」收到 `400 申请已经被处理`，那条却没被自动删除）。
   */
  joinSyncIntervalMs: number;
  /**
   * 机器人定时发言（**默认关**）。
   *
   * 每群群管可以按 cron 给本群配机器人的定时发言；这个开关是**总开关**，
   * 关着时所有任务都不触发（任务本身仍然保留，页面上会提示总开关关着）。
   */
  scheduledAnnounceEnabled: boolean;
  /** 定时发言每群每小时上限（默认 6；`0` = 不限制）。 */
  scheduledAnnounceHourlyLimit: number;
  /** 活动与定时发言能不能 @全体成员（默认关；先用 `/testat all` 试通再开）。 */
  mentionEveryoneEnabled: boolean;
  /** SQLite 定时备份的间隔（小时，默认 24；`0` = 关闭）。PostgreSQL 不由机器人备份。 */
  dbBackupIntervalHours: number;
  /** 定时备份保留最近几份（默认 7，至少 1）。 */
  dbBackupKeep: number;
  /** 有人加好友、把机器人拉进群时，私信对方使用引导（默认关，ADR-0110）。 */
  newcomerGuideEnabled: boolean;
  /** 每日 / 每周小结几点发（0–23，按展示时区，默认 9）。 */
  digestHour: number;
  /**
   * 活动统计图片的字体下载地址（`ACTIVITY_STATS_FONT_URL`）。
   *
   * 系统已有中文字体（Windows 雅黑 / Linux Noto CJK 等）时不会用到；
   * 找不到系统字体才下载并缓存到 `data/fonts/`（gitignored，不随包提交）。
   * 设为空字符串表示「只允许系统字体」，下载失败则统计图降级为文字统计卡。
   */
  activityStatsFontUrl: string;
  /** 从 GitHub 下载文件走哪条线路：`auto`、`direct` 或镜像代号（ADR-0113；热改项）。 */
  downloadMirror: string;
  /** 管理后台会话的滑动过期（分钟，默认 720；热改项）。 */
  adminApiSessionTtlMinutes: number;
  /** 管理后台一次性登录令牌的有效期（分钟，默认 10；热改项）。 */
  adminApiTokenTtlMinutes: number;
  /** 管理后台每个会话每分钟的请求上限（默认 60；`0` = 不限；热改项）。 */
  adminApiRateLimitPerMinute: number;
  /** 群管理员、审核员能不能登录管理后台（ADR-0093）。 */
  adminApiGroupLogin: boolean;
}

export type MenuFirstPushMode = "memory" | "persistent";

/** 私信首次交互主菜单的记录方式的内置默认值（正式入口入库持久化）。 */
export const DEFAULT_MENU_FIRST_PUSH: MenuFirstPushMode = "persistent";

/** 事件通道：WebSocket 长连接（默认）或 Webhook 回调（§D5）。 */
export type EventMode = "websocket" | "webhook";
/**
 * 解析事件通道（`EVENT_MODE`）。
 *
 * 未设置 = `websocket`（保持既有部署行为）；两条通道**二选一**，避免同一事件被重复消费。
 */
export function resolveEventMode(value: string | undefined): EventMode {
  const raw = value?.trim().toLowerCase() ?? "";
  if (raw.length === 0 || raw === "websocket" || raw === "ws") {
    return "websocket";
  }
  if (raw === "webhook" || raw === "http") {
    return "webhook";
  }
  throw new Error(`EVENT_MODE 只支持 websocket / webhook，收到：${value}`);
}

function asBool(value: string | undefined, fallback = false): boolean {
  if (!value) {
    return fallback;
  }
  return ["1", "true", "yes", "y", "on"].includes(value.trim().toLowerCase());
}

function asInt(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    throw new Error(`invalid integer value: ${value}`);
  }
  return parsed;
}

/** 非负整数（`0` 合法，用于「不限制」语义）。 */
function asNonNegativeInt(value: string | undefined, fallback: number): number {
  const parsed = asInt(value, fallback);
  if (parsed < 0) {
    throw new Error(`invalid non-negative integer value: ${value}`);
  }
  return parsed;
}

/**
 * 文本配置。
 *
 * 未设置（`undefined`）用默认值；显式设成空字符串表示「按空值处理」
 * （例如 `ACTIVITY_STATS_FONT_URL=` 表示只允许系统字体、不下载）。
 */
function asText(value: string | undefined, fallback: string): string {
  return value === undefined ? fallback : value.trim();
}

function splitCsv(value: string | undefined): string[] {  if (!value) {
    return [];
  }
  return value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * 取第一个非空白的值（都为空时返回空串）。
 *
 * `.env` 里留空写成 `WEBHOOK_SECRET=` 是常态，此时 dotenv 给的是空字符串而不是 `undefined`，
 * 用 `??` 回退会「卡住」空值 —— 必须按「空白 = 没填」处理才能落到下一个候选。
 */
function firstNonBlank(...values: (string | undefined)[]): string {
  for (const value of values) {
    const trimmed = value?.trim() ?? "";
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return "";
}

/**
 * 解析数据库目标。
 *
 * - 未设置 `DATABASE_URL`：默认 SQLite 文件（可用 `SQLITE_PATH` 覆盖）；
 * - `postgres://` / `postgresql://`：PostgreSQL；
 * - `sqlite:` 前缀或普通路径：SQLite；
 * - `memory` / `:memory:`：纯内存，重启即丢。
 */
export function resolveDatabaseTarget(
  databaseUrl: string | undefined,
  sqlitePath?: string,
): DatabaseTarget {
  const raw = databaseUrl?.trim() ?? "";
  if (raw.length === 0) {
    return sqliteTarget(sqlitePath?.trim() || DEFAULT_SQLITE_PATH);
  }

  const lower = raw.toLowerCase();
  if (lower === "memory" || lower === ":memory:" || lower === "sqlite::memory:") {
    return { driver: "memory" };
  }
  if (lower.startsWith("postgres://") || lower.startsWith("postgresql://")) {
    return { driver: "postgres", url: raw };
  }
  if (lower.startsWith("sqlite:")) {
    const path =
      raw.slice("sqlite:".length).replace(/^\/\//u, "") || DEFAULT_SQLITE_PATH;
    return sqliteTarget(path);
  }
  // 没有方言前缀时按 SQLite 文件路径处理，方便直接写 ./data/bot.db
  return sqliteTarget(raw);
}

function sqliteTarget(path: string): DatabaseTarget {
  return path === ":memory:" || path === "memory"
    ? { driver: "memory" }
    : { driver: "sqlite", path };
}

/**
 * 从进程环境（含 `.env` 载入结果）读**核心**配置。
 *
 * ⚠️ 热改项（保留期 / 周期 / 部署监测 / 定时发言 / 管理后台 TTL 等）**不在这里读 `.env`**：
 * 它们的内置默认值见上面的 `DEFAULT_*`，`.env` 里写了只会在启动时导入库一次
 * （`importEnvSettingsToStore`，ADR-0066）。唯一的例外是 `displayTimezone`（`TZ`）——
 * 日志时间在连库之前就要用。
 */
export function loadSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  const databaseUrl = env.DATABASE_URL?.trim() ?? "";
  return {
    qqBotAppId: env.QQ_BOT_APP_ID ?? "",
    qqBotClientSecret: env.QQ_BOT_CLIENT_SECRET ?? "",
    eventMode: resolveEventMode(env.EVENT_MODE),
    webhookPort: asNonNegativeInt(env.WEBHOOK_PORT, 3000),
    webhookHost: asText(env.WEBHOOK_HOST, "127.0.0.1"),
    webhookPath: asText(env.WEBHOOK_PATH, "/webhook/qq"),
    // 留空（`WEBHOOK_SECRET=`）视为没填，回落到机器人密钥：`??` 认不出空字符串
    webhookSecret: firstNonBlank(env.WEBHOOK_SECRET, env.QQ_BOT_CLIENT_SECRET),
    qqBotToken: env.QQ_BOT_TOKEN ?? "",
    qqBotSandbox: asBool(env.QQ_BOT_SANDBOX),
    qqBotCacheFile: env.QQ_BOT_CACHE_FILE ?? DEFAULT_BOT_CACHE_FILE,
    classIndexFile: env.CLASS_INDEX_FILE ?? DEFAULT_CLASS_INDEX_FILE,
    databaseUrl,
    databaseTarget: resolveDatabaseTarget(env.DATABASE_URL, env.SQLITE_PATH),
    adminUserIds: splitCsv(env.ADMIN_USER_IDS),
    logLevel: (env.LOG_LEVEL ?? "info").toUpperCase(),
    logFile: env.LOG_FILE ?? "logs/qq-group-ops.log",
    logConsole: asBool(env.LOG_CONSOLE, true),
    logColor: env.LOG_COLOR ?? "auto",
    // ── 以下都是热改项：默认值固定在代码里，`.env` 只当一次性导入来源（ADR-0066）──
    rawMessageRetentionDays: DEFAULT_RAW_MESSAGE_RETENTION_DAYS,
    // 展示时区是例外：默认仍是 `TZ`（日志时间在连库之前就要用）。
    // 留空（`TZ=`）视为没填，直接用内置默认 —— 否则会白 warn 一条「非法时区」。
    displayTimezone: firstNonBlank(env.TZ) || DEFAULT_DISPLAY_TIME_ZONE,
    auditLogRetentionDays: DEFAULT_AUDIT_LOG_RETENTION_DAYS,
    menuFirstPush: DEFAULT_MENU_FIRST_PUSH,
    joinRequestTtlDays: DEFAULT_JOIN_REQUEST_TTL_DAYS,
    activityNotifyDailyLimit: DEFAULT_ACTIVITY_NOTIFY_DAILY_LIMIT,
    activityNotifyRatePerSecond: DEFAULT_ACTIVITY_NOTIFY_RATE_PER_SECOND,
    appealHoldMinutes: DEFAULT_APPEAL_HOLD_MINUTES,
    scanIntervalMs: DEFAULT_SCAN_INTERVAL_MS,
    autoRestartOnDeploy: DEFAULT_AUTO_RESTART_ON_DEPLOY,
    deployRestartDelayMinutes: DEFAULT_DEPLOY_RESTART_DELAY_MINUTES,
    deployCheckIntervalMs: DEFAULT_DEPLOY_CHECK_INTERVAL_MS,
    pullReleases: DEFAULT_PULL_RELEASES,
    joinSyncIntervalMs: DEFAULT_JOIN_SYNC_INTERVAL_MS,
    scheduledAnnounceEnabled: DEFAULT_SCHEDULED_ANNOUNCE_ENABLED,
    scheduledAnnounceHourlyLimit: DEFAULT_SCHEDULED_ANNOUNCE_HOURLY_LIMIT,
    mentionEveryoneEnabled: DEFAULT_MENTION_EVERYONE_ENABLED,
    dbBackupIntervalHours: DEFAULT_DB_BACKUP_INTERVAL_HOURS,
    dbBackupKeep: DEFAULT_DB_BACKUP_KEEP,
    newcomerGuideEnabled: DEFAULT_NEWCOMER_GUIDE_ENABLED,
    digestHour: DEFAULT_DIGEST_HOUR,
    activityStatsFontUrl: DEFAULT_ACTIVITY_STATS_FONT_URL,
    downloadMirror: DEFAULT_DOWNLOAD_MIRROR,
    adminApiSessionTtlMinutes: DEFAULT_ADMIN_API_SESSION_TTL_MINUTES,
    adminApiTokenTtlMinutes: DEFAULT_ADMIN_API_TOKEN_TTL_MINUTES,
    adminApiRateLimitPerMinute: DEFAULT_ADMIN_API_RATE_LIMIT_PER_MINUTE,
    adminApiGroupLogin: DEFAULT_ADMIN_API_GROUP_LOGIN,
  };
}

export function hasQqCredentials(settings: Settings): boolean {
  return Boolean(settings.qqBotAppId && settings.qqBotClientSecret);
}
