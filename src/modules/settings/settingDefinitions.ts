import { isLineCode } from "../../infra/download/lines.js";

/**
 * 可热改的平台配置项（**非核心**项：核心项留在 `.env`，见 ADR-0066 与 docs/CONFIGURATION.md）。
 *
 * 每一项都对应 `Settings` 上的一个字段，因此取值仍然是类型安全的：
 * `store.get("scanIntervalMs")` 的类型就是 `number`。
 *
 * **默认值来自代码**（`Settings` 的 `loadSettings()` 只填内置默认值）：`.env` 里写了这些键
 * 只在**启动时导入库一次**（`importEnvSettingsToStore`），此后一切以库为准 —— 见 ADR-0066。
 * 唯一的例外是 `displayTimezone`（`TZ`）：日志时间在连库之前就要用，所以它仍然是
 * 「`.env` 默认 + 库覆盖」（下面 `SettingDefinition.envBacked`）。
 */
export const HOT_SETTING_KEYS = [
  "auditLogRetentionDays",
  "rawMessageRetentionDays",
  "joinRequestTtlDays",
  "menuFirstPush",
  "activityNotifyDailyLimit",
  "activityNotifyRatePerSecond",
  "appealHoldMinutes",
  "scanIntervalMs",
  "autoRestartOnDeploy",
  "deployRestartDelayMinutes",
  "deployCheckIntervalMs",
  "pullReleases",
  "joinSyncIntervalMs",
  "scheduledAnnounceEnabled",
  "scheduledAnnounceHourlyLimit",
  "mentionEveryoneEnabled",
  "dbBackupIntervalHours",
  "dbBackupKeep",
  "newcomerGuideEnabled",
  "digestHour",
  "activityStatsFontUrl",
  "downloadMirror",
  "displayTimezone",
  "adminApiSessionTtlMinutes",
  "adminApiTokenTtlMinutes",
  "adminApiRateLimitPerMinute",
  "adminApiGroupLogin",
] as const;

export type HotSettingKey = (typeof HOT_SETTING_KEYS)[number];

export interface SettingDefinition {
  key: HotSettingKey;
  /**
   * `.env` 里的名字。
   *
   * - `envBacked` 为 true：启动默认值来自这个环境变量（面板上显示「来源」用）；
   * - 否则：它只是**一次性导入**的来源键（`.env` 里写了就在启动时导入库一次，见 ADR-0066）。
   */
  envKey: string;
  label: string;
  /** 按钮上的短名（卡片一行最多 12 个字，两列必须短）。 */
  short: string;
  unit: string;
  /**
   * 这一项的启动默认值是否仍然取自 `.env`（核心项）。
   *
   * 留空 = `false`：默认值来自代码（`loadSettings()`），`.env` 只在启动时导入一次。
   * 只有「连库之前就要用」的项才置 true（目前只有展示时区 `TZ`）。
   */
  envBacked?: boolean | undefined;
  /** 解析 + 校验一段用户输入；失败给出能直接展示的中文原因。 */
  parse(raw: string): ParsedSetting;
  /** 面板上显示当前值。 */
  describe(value: unknown): string;
}

export type ParsedSetting =
  | { ok: true; value: number | boolean | string }
  | { ok: false; error: string };

/** 整数解析：范围 + 中文错误信息。 */
function intSetting(
  key: HotSettingKey,
  envKey: string,
  label: string,
  short: string,
  unit: string,
  min: number,
  max: number,
  describe?: (value: number) => string,
): SettingDefinition {
  return {
    key,
    envKey,
    label,
    short,
    unit,
    parse: (raw) => {
      const trimmed = raw.trim();
      if (!/^-?\d+$/u.test(trimmed)) {
        return { ok: false, error: `${label}必须为整数（收到：${raw}）` };
      }
      const value = Number.parseInt(trimmed, 10);
      if (value < min || value > max) {
        return {
          ok: false,
          error: `${label}必须在 ${min}–${max} 之间（收到：${value}）`,
        };
      }
      return { ok: true, value };
    },
    describe: describe ?? ((value: unknown) => `${String(value)}${unit ? ` ${unit}` : ""}`),
  };
}

function boolSetting(
  key: HotSettingKey,
  envKey: string,
  label: string,
  short: string,
): SettingDefinition {
  return {
    key,
    envKey,
    label,
    short,
    unit: "",
    parse: (raw) => {
      const value = raw.trim().toLowerCase();
      if (["1", "on", "true", "开", "是", "yes"].includes(value)) {
        return { ok: true, value: true };
      }
      if (["0", "off", "false", "关", "否", "no"].includes(value)) {
        return { ok: true, value: false };
      }
      return { ok: false, error: `${label}只能为 开 / 关（或 on / off）` };
    },
    describe: (value: unknown) => (value === true ? "开" : "关"),
  };
}

/** 可热改项的定义（顺序即面板顺序）。 */
export const SETTING_DEFINITIONS: readonly SettingDefinition[] = [
  intSetting("auditLogRetentionDays", "AUDIT_LOG_RETENTION_DAYS", "审计日志保留", "审计保留", "天", -1, 3650, retentionLabel),
  intSetting("rawMessageRetentionDays", "RAW_MESSAGE_RETENTION_DAYS", "处罚原文保留", "原文保留", "天", -1, 365, retentionLabel),
  intSetting("joinRequestTtlDays", "JOIN_REQUEST_TTL_DAYS", "待审批申请有效期", "审批有效期", "天", -1, 365, retentionLabel),
  {
    key: "menuFirstPush",
    envKey: "MENU_FIRST_PUSH",
    label: "首次菜单推送",
    short: "首次菜单",
    unit: "",
    parse: (raw) => {
      const value = raw.trim().toLowerCase();
      // 兼容老 `.env` 里写过的别名（原 `resolveMenuFirstPushMode` 的口径），避免迁移时漂移
      if (value === "memory" || value === "mem") {
        return { ok: true, value: "memory" };
      }
      if (
        value === "persistent" ||
        value === "db" ||
        value === "database"
      ) {
        return { ok: true, value: "persistent" };
      }
      return { ok: false, error: "只能为 persistent（入库去重）或 memory（仅内存）" };
    },
    describe: (value: unknown) =>
      value === "persistent" ? "persistent（入库）" : "memory（内存）",
  },
  intSetting("activityNotifyDailyLimit", "ACTIVITY_NOTIFY_DAILY_LIMIT", "活动通知每日上限", "每日上限", "条", 0, 10000),
  intSetting("activityNotifyRatePerSecond", "ACTIVITY_NOTIFY_RATE_PER_SECOND", "活动通知速率", "通知速率", "条/秒", 1, 100),
  intSetting("appealHoldMinutes", "APPEAL_HOLD_MINUTES", "申诉超时轮转", "申诉超时", "分钟", 1, 10080),
  intSetting("scanIntervalMs", "SCAN_INTERVAL_MS", "扫描周期", "扫描周期", "毫秒", 0, 3_600_000, (value) =>
    value === 0 ? "关闭所有周期任务" : `${value} 毫秒`,
  ),
  boolSetting("autoRestartOnDeploy", "AUTO_RESTART_ON_DEPLOY", "部署后自动重启", "自动重启"),
  intSetting("deployRestartDelayMinutes", "DEPLOY_RESTART_DELAY_MINUTES", "自动重启宽限", "重启宽限", "分钟", 0, 1440),
  intSetting("deployCheckIntervalMs", "DEPLOY_CHECK_INTERVAL_MS", "部署检查周期", "检查周期", "毫秒", 1000, 3_600_000),
  boolSetting("pullReleases", "PULL_RELEASES", "自动下载新版本", "自动下载"),
  intSetting("joinSyncIntervalMs", "JOIN_SYNC_INTERVAL_MS", "入群申请对账周期", "申请对账", "毫秒", 0, 86_400_000, (value) =>
    value === 0 ? "关闭（仅在 /sync 时对账）" : `每 ${Math.round(value / 60_000)} 分钟对账一次`,
  ),
  boolSetting("scheduledAnnounceEnabled", "SCHEDULED_ANNOUNCE_ENABLED", "定时发言总开关", "定时发言"),
  intSetting("scheduledAnnounceHourlyLimit", "SCHEDULED_ANNOUNCE_HOURLY_LIMIT", "定时发言每小时上限", "发言上限", "条", 0, 100, (value) =>
    value === 0 ? "不限制" : `每群每小时 ${value} 条`,
  ),
  boolSetting("mentionEveryoneEnabled", "MENTION_EVERYONE_ENABLED", "@全体成员总开关", "@全体"),
  {
    key: "activityStatsFontUrl",
    envKey: "ACTIVITY_STATS_FONT_URL",
    label: "统计图字体地址",
    short: "字体地址",
    unit: "",
    parse: (raw) => {
      const value = raw.trim();
      if (value === "") {
        return { ok: true, value: "" };
      }
      if (!/^https?:\/\//u.test(value)) {
        return { ok: false, error: "必须为 http(s):// 开头的地址，或留空" };
      }
      return { ok: true, value };
    },
    describe: (value: unknown) => (value === "" ? "（未设置）" : String(value)),
  },
  {
    key: "downloadMirror",
    envKey: "DOWNLOAD_MIRROR",
    label: "下载镜像",
    short: "下载镜像",
    unit: "",
    // 这里只查写法：存着的镜像后来从清单里去掉了，也不能悄悄当成「自动」
    parse: (raw) => {
      const value = raw.trim().toLowerCase();
      return isLineCode(value)
        ? { ok: true, value }
        : { ok: false, error: "只能为 auto（自动）、direct（直连）或镜像代号" };
    },
    describe: (value: unknown) =>
      value === "auto"
        ? "自动（选择最快的线路）"
        : value === "direct"
          ? "直连"
          : String(value),
  },
  {
    key: "displayTimezone",
    envKey: "TZ",
    label: "展示时区",
    short: "时区",
    unit: "",
    // 日志时间在连库之前就要用：这一项仍然以 `.env` 为启动默认值（见 ADR-0066）
    envBacked: true,
    parse: (raw) => {
      const value = raw.trim();
      try {
        new Intl.DateTimeFormat("zh-CN", { timeZone: value });
        return { ok: true, value };
      } catch {
        return { ok: false, error: `不是有效时区（如 Asia/Shanghai）：${value}` };
      }
    },
    describe: (value: unknown) => String(value),
  },
  intSetting("dbBackupIntervalHours", "DB_BACKUP_INTERVAL_HOURS", "数据库定时备份间隔", "备份间隔", "小时", 0, 720, (value) =>
    value === 0 ? "关闭" : `每 ${value} 小时一份`,
  ),
  intSetting("dbBackupKeep", "DB_BACKUP_KEEP", "数据库备份保留份数", "备份份数", "份", 1, 365),
  boolSetting("newcomerGuideEnabled", "NEWCOMER_GUIDE_ENABLED", "加好友和进群引导", "新人引导"),
  intSetting("digestHour", "DIGEST_HOUR", "每日 / 每周小结的发送时间", "小结时间", "点", 0, 23, (value) =>
    `${value}:00`,
  ),
  intSetting(
    "adminApiSessionTtlMinutes",
    "ADMIN_API_SESSION_TTL_MINUTES",
    "管理后台会话有效期",
    "会话有效期",
    "分钟",
    1,
    10080,
    (value) =>
      value >= 1440 && value % 1440 === 0 ? `${value / 1440} 天` : `${value} 分钟`,
  ),
  intSetting(
    "adminApiTokenTtlMinutes",
    "ADMIN_API_TOKEN_TTL_MINUTES",
    "登录令牌有效期",
    "令牌有效期",
    "分钟",
    1,
    1440,
  ),
  intSetting(
    "adminApiRateLimitPerMinute",
    "ADMIN_API_RATE_LIMIT_PER_MINUTE",
    "管理后台每分钟限流",
    "后台限流",
    "次/分钟",
    0,
    100_000,
    (value) => (value === 0 ? "不限" : `每分钟 ${value} 次`),
  ),
  boolSetting("adminApiGroupLogin", "ADMIN_API_GROUP_LOGIN", "群管理员登录后台", "群管登录"),
];

/**
 * 仍然以 `.env` 为启动默认值的项（核心项：改了要重启 / 连库之前就要用）。
 *
 * 其余项一律「代码内置默认 + 库覆盖」；`.env` 里写了它们只在**启动时导入一次**。
 */
export function isEnvBacked(definition: SettingDefinition): boolean {
  return definition.envBacked === true;
}

/** 需要在启动时从 `.env` 一次性导入库的键（= 除 `envBacked` 以外的全部热改项）。 */
export const IMPORTED_FROM_ENV_KEYS: readonly HotSettingKey[] =
  SETTING_DEFINITIONS.filter((definition) => !isEnvBacked(definition)).map(
    (definition) => definition.key,
  );

function retentionLabel(value: number): string {
  if (value === -1) {
    return "永久保留";
  }
  if (value === 0) {
    return "关闭（不保留 / 不清理）";
  }
  return `${value} 天`;
}

export function definitionOf(key: HotSettingKey): SettingDefinition {
  const definition = SETTING_DEFINITIONS.find((item) => item.key === key);
  if (!definition) {
    throw new Error(`未知的可热改配置项：${key}`);
  }
  return definition;
}

export function findDefinition(key: string): SettingDefinition | undefined {
  return SETTING_DEFINITIONS.find((item) => item.key === key);
}

/**
 * 按 `.env` 里的名字找定义（`TZ` → `displayTimezone`）。
 *
 * 配置页据此判断「这个 `.env` 键是不是已经能在可改项里改」：是的话就别在只读段再列一遍
 * （同一个键两处出现，运维会以为不能改 —— 真机反馈过）。
 */
export function findDefinitionByEnvKey(
  envKey: string,
): SettingDefinition | undefined {
  return SETTING_DEFINITIONS.find((item) => item.envKey === envKey);
}

/** 解析库里存的 JSON；类型不符合定义时算坏值。 */
export function parseStored(
  raw: string,
  definition: SettingDefinition,
): ParsedSetting {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, error: `数据库中的值不是 JSON（${raw}），已跳过` };
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return definition.parse(String(value));
  }
  if (typeof value === "string") {
    return definition.parse(value);
  }
  return { ok: false, error: `数据库中的值类型不正确（${raw}），已跳过` };
}
