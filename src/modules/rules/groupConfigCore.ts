import { formatDuration } from "../../kernel/duration.js";
import { JoinDecisionMode } from "../../kernel/enums.js";
import {
  isClockTime,
  isScheduleField,
  type RuleSchedule,
  type ScheduledRules,
} from "./ruleSchedules.js";

/**
 * groupConfig 的类型、常量与纯函数（`groupConfig.ts` 会再导出其中的公开名字）。
 */

/** 违规处理动作（§B2 多选重构 2026-09-26）：五个动作互相独立、可任意组合。 */
export interface PunishActions {
  /** 发送群规则警告文案（处罚通知卡）。 */
  warn: boolean;
  /** 撤回命中消息。 */
  recall: boolean;
  /** 禁言（时长取 `muteDurationSeconds`）。 */
  mute: boolean;
  /** 移出群。 */
  kick: boolean;
  /** 拉黑（本群）：落本地黑名单 + 尝试官方拉黑；官方要求目标不在群中，失败只记日志。 */
  blacklist: boolean;
}

export const PUNISH_ACTION_KEYS = [
  "warn",
  "recall",
  "mute",
  "kick",
  "blacklist",
] as const;
export type PunishActionKey = (typeof PUNISH_ACTION_KEYS)[number];

export const PUNISH_ACTION_LABELS: Record<PunishActionKey, string> = {
  warn: "警告",
  recall: "撤回",
  mute: "禁言",
  kick: "移出群",
  blacklist: "拉黑",
};

/** 默认只警告（与重构前的默认行为一致：`keywordPunish=none` + 不撤回）。 */
export const DEFAULT_PUNISH_ACTIONS: PunishActions = {
  warn: true,
  recall: false,
  mute: false,
  kick: false,
  blacklist: false,
};

/** 容错解析五动作集合；没有任何有效布尔值时返回 `undefined`（视为未设置）。 */
export function normalizePunishActions(value: unknown): PunishActions | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const source = value as Record<string, unknown>;
  const result: PunishActions = { ...DEFAULT_PUNISH_ACTIONS };
  let seen = false;
  for (const key of PUNISH_ACTION_KEYS) {
    if (typeof source[key] === "boolean") {
      result[key] = source[key];
      seen = true;
    }
  }
  return seen ? result : undefined;
}

/** 五动作的中文描述（卡片与审计复用）：`警告 + 撤回 + 禁言` / `仅警告` / `不处理`。 */
export function describePunishActions(actions: PunishActions): string {
  const labels = PUNISH_ACTION_KEYS.filter((key) => actions[key]).map(
    (key) => PUNISH_ACTION_LABELS[key],
  );
  if (labels.length === 0) {
    return "不处理";
  }
  return labels.join(" + ");
}

/** 屡犯加重的一档：`warn`、`kick`，或禁言秒数（写成数字）。 */
export const ESCALATION_WARN = "warn";
export const ESCALATION_KICK = "kick";
export const ESCALATION_MAX_STEPS = 6;

/** `第 1 次警告，第 2 次禁言 10 分钟，第 3 次起禁言 1 天`。 */
export function describeEscalationSteps(steps: readonly string[]): string {
  return steps
    .map((step, index) => {
      const label =
        step === ESCALATION_WARN
          ? "警告"
          : step === ESCALATION_KICK
            ? "移出群"
            : `禁言 ${formatDuration(Number(step))}`;
      const last = index === steps.length - 1 && index > 0;
      return `第 ${index + 1} 次${last ? "起" : ""}${label}`;
    })
    .join("，");
}

export interface GroupConfig {
  groupId: string;
  enabled?: boolean;
  joinAuditEnabled?: boolean;
  autoApproveJoin?: boolean;
  keywords?: readonly string[];
  /** 例外词：关键词出现在这些词里面时不算命中（如关键词「操」、例外词「体操」）。 */
  keywordExceptions?: readonly string[];
  /** 消息侧正则规则：每条一个正则，命中后与关键词走同一条处罚管道（§B1）。 */
  regexRules?: readonly string[];
  /** 用户白名单：这些 userId 不做关键词 / 正则判断（审核员豁免之外的补充，§B1）。 */
  userWhitelist?: readonly string[];
  wordFilterEnabled?: boolean;
  exportEnabled?: boolean;
  rawMessageRetentionDays?: number;
  muteDurationSeconds?: number;
  warningMessage?: string;
  /**
   * 违规处理动作（多选）：警告 / 撤回 / 禁言 / 踢出 / 拉黑（§B2 2026-09-26 重构）。
   *
   * 覆盖时是**整组替换**（不是逐位合并），避免"只改一个开关"把别的动作带偏。
   */
  punishActions?: PunishActions;
  /** 刷屏处理（默认关）。 */
  floodEnabled?: boolean;
  /** `floodWindowSeconds` 秒内发满这么多条算刷屏。 */
  floodMaxMessages?: number;
  floodWindowSeconds?: number;
  /** 一分钟内同一句话发满这么多次算刷屏；0 = 不看重复。 */
  floodMaxRepeats?: number;
  floodActions?: PunishActions;
  /** 拦外部链接 / 群号 / 分享卡片（各自独立，默认都关）。 */
  blockLinks?: boolean;
  blockGroupNumbers?: boolean;
  blockCards?: boolean;
  /** 放行的网址：只存域名，子域名一起放行。 */
  allowedHosts?: readonly string[];
  /** 只查进群不满这么多天的人；0 = 所有人。 */
  adNewcomerDays?: number;
  adActions?: PunishActions;
  /** 屡犯加重（默认关）：开启后警告 / 禁言 / 踢出按第几次违规决定。 */
  escalationEnabled?: boolean;
  /** 统计最近多少天的违规。 */
  escalationDays?: number;
  /** 每一档的处理，按次数排，超过后一直用最后一档。 */
  escalationSteps?: readonly string[];
  /** 入群申请的决策模式。 */
  joinDecision?: JoinDecisionMode;
  /** 入群答案是否必须包含班级库中的班级。 */
  joinRequireClass?: boolean;
  /** 入群答案是否必须包含姓名。 */
  joinRequireName?: boolean;
  /** 入群申请要和本群导入的名单对得上（默认关）；对不上转人工，不自动拒绝。 */
  joinRequireListed?: boolean;
  /** 申请超过几小时没处理就私信提醒审核员；0 = 不提醒（默认）。 */
  joinRemindHours?: number;
  /** 入群答案必须匹配的额外正则。 */
  joinAnswerPattern?: string;
  /** 需要人工审核时是否给出审核意见。 */
  joinReviewOpinion?: boolean;
  /** 机器人自动通过/拒绝的申请是否也推送给审核员（默认只推需要人工处理的）。 */
  notifyAutoApproved?: boolean;
  /** 入群白名单学院（空 = 不限）；由规则子卡从班级库点选。 */
  allowColleges?: readonly string[];
  /** 入群黑名单学院（优先于白名单）。 */
  denyColleges?: readonly string[];
  /** 入群白名单年级（两位，如 22；空 = 不限）。 */
  allowYears?: readonly string[];
  /** 入群黑名单年级（两位）。 */
  denyYears?: readonly string[];
  /** 迎新：新成员加入群时，是否在**群内** @ 他并发出欢迎卡（默认关；不做私信欢迎）。 */
  welcomeEnabled?: boolean;
  /** 欢迎语，支持 `{成员}` 占位（替换成 @ 该成员的 Markdown）。 */
  welcomeMessage?: string;
  /** 欢迎卡带「看群规 / 填资料 / 看活动」按钮（默认关）。 */
  welcomeButtons?: boolean;
  /** 「看群规」发给成员的内容；空 = 不显示这个按钮。 */
  groupRulesText?: string;
  /** 按时段换规则（空 = 全天一样）；整份替换。 */
  schedules?: readonly RuleSchedule[];
}

/** 合并默认值之后的生效配置：每个字段都有值。 */
export type EffectiveGroupConfig = Required<GroupConfig>;

/** 局部覆盖：只写显式设置的字段，其余继承上一级。 */
export type GroupConfigOverride = GroupConfig;

/** 全局默认配置使用的保留 group id。 */
export const DEFAULT_GROUP_ID = "__default__";

/** 存在 `group_configs` 里的字段（写入时是整行快照）。 */
export const SQL_FIELDS = [
  "enabled",
  "joinAuditEnabled",
  "autoApproveJoin",
  "keywords",
  "wordFilterEnabled",
  "exportEnabled",
  "rawMessageRetentionDays",
  "muteDurationSeconds",
  "warningMessage",
] as const satisfies readonly (keyof GroupConfigOverride)[];

/** 存在 `group_settings` 键值表里的扩展字段（可以随时新增，不需要迁移）。 */
export const SETTING_FIELDS = [
  "punishActions",
  "keywordExceptions",
  "regexRules",
  "userWhitelist",
  "floodEnabled",
  "floodMaxMessages",
  "floodWindowSeconds",
  "floodMaxRepeats",
  "floodActions",
  "blockLinks",
  "blockGroupNumbers",
  "blockCards",
  "allowedHosts",
  "adNewcomerDays",
  "adActions",
  "escalationEnabled",
  "escalationDays",
  "escalationSteps",
  "joinDecision",
  "joinRequireClass",
  "joinRequireName",
  "joinRequireListed",
  "joinRemindHours",
  "joinAnswerPattern",
  "joinReviewOpinion",
  "notifyAutoApproved",
  "allowColleges",
  "denyColleges",
  "allowYears",
  "denyYears",
  "welcomeEnabled",
  "welcomeMessage",
  "welcomeButtons",
  "groupRulesText",
  "schedules",
] as const satisfies readonly (keyof GroupConfigOverride)[];

export type GroupSettingKey = (typeof SETTING_FIELDS)[number];

/**
 * 所有会真正写入数据库的配置字段（`group_configs` 列 + `group_settings` 键值）。
 *
 * 新增规则字段时必须加进 `SQL_FIELDS` 或 `SETTING_FIELDS`，否则只会留在内存里；
 * `test/groupConfig.test.ts` 会用这份清单校验「配置字段 = 可持久化字段」。
 */
export const PERSISTED_CONFIG_FIELDS = [
  ...SQL_FIELDS,
  ...SETTING_FIELDS,
] as const satisfies readonly (keyof GroupConfigOverride)[];

export type PersistedConfigField = (typeof PERSISTED_CONFIG_FIELDS)[number];

export const DEFAULT_CONFIG: EffectiveGroupConfig = {
  groupId: DEFAULT_GROUP_ID,
  enabled: true,
  joinAuditEnabled: true,
  autoApproveJoin: false,
  keywords: [],
  keywordExceptions: [],
  regexRules: [],
  userWhitelist: [],
  wordFilterEnabled: true,
  exportEnabled: false,
  rawMessageRetentionDays: 0,
  muteDurationSeconds: 600,
  warningMessage: "请遵守群规，不要发送违规内容。",
  punishActions: { ...DEFAULT_PUNISH_ACTIONS },
  floodEnabled: false,
  // QQ 一次能选 9 张图，每张算一条消息：默认要比它多
  floodMaxMessages: 12,
  floodWindowSeconds: 10,
  floodMaxRepeats: 4,
  floodActions: { ...DEFAULT_PUNISH_ACTIONS, recall: true, mute: true },
  blockLinks: false,
  blockGroupNumbers: false,
  blockCards: false,
  allowedHosts: [],
  adNewcomerDays: 0,
  adActions: { ...DEFAULT_PUNISH_ACTIONS, recall: true },
  escalationEnabled: false,
  escalationDays: 30,
  escalationSteps: [ESCALATION_WARN, "600", "86400"],
  joinDecision: JoinDecisionMode.Manual,
  joinRequireClass: false,
  joinRequireName: false,
  joinRequireListed: false,
  joinRemindHours: 0,
  joinAnswerPattern: "",
  joinReviewOpinion: true,
  notifyAutoApproved: false,
  allowColleges: [],
  denyColleges: [],
  allowYears: [],
  denyYears: [],
  welcomeEnabled: false,
  welcomeMessage: "欢迎 {成员} 加入本群！请先阅读群规则，如有疑问请联系管理员。",
  welcomeButtons: false,
  groupRulesText: "",
  schedules: [],
};

/** 列表类字段：写入时统一去空白、去重、排序。 */
export const LIST_FIELDS = [
  "keywords",
  "keywordExceptions",
  "regexRules",
  "userWhitelist",
  "allowedHosts",
  "allowColleges",
  "denyColleges",
  "allowYears",
  "denyYears",
] as const satisfies readonly (keyof GroupConfigOverride)[];

/** 动作集合类字段：整组替换，无效值当作没设置。 */
const ACTION_FIELDS = [
  "punishActions",
  "floodActions",
  "adActions",
] as const satisfies readonly (keyof GroupConfigOverride)[];

/** 去重、去空白并排序，保证内存态与数据库载入态顺序一致。 */
export function normalizeKeywords(keywords: readonly string[]): string[] {
  const trimmed = keywords.map((keyword) => keyword.trim());
  return [...new Set(trimmed.filter((keyword) => keyword.length > 0))].sort();
}

/** 规范化已设置的列表字段，其余字段原样保留。 */
export function normalizeLists<T extends GroupConfigOverride>(config: T): T {
  const result = { ...config };
  for (const field of LIST_FIELDS) {
    const items = config[field];
    if (items !== undefined) {
      result[field] = normalizeKeywords(items);
    }
  }
  return result;
}

export function normalizeOverride(override: GroupConfigOverride): GroupConfigOverride {
  const result = normalizeLists(override);
  for (const field of ACTION_FIELDS) {
    const actions = normalizePunishActions(override[field]);
    if (actions !== undefined) {
      result[field] = actions;
    }
  }
  return result;
}

/** 抽出只包含「已显式设置」字段的对象（用于合并进 EffectiveGroupConfig）。 */
export function slimOverride(override: GroupConfigOverride): GroupConfigOverride {
  const result: GroupConfigOverride = { groupId: override.groupId };
  for (const field of PERSISTED_CONFIG_FIELDS) {
    if (override[field] !== undefined) {
      // 逐字段拷贝：字段类型各不相同，这里以 keyof 索引赋值
      (result as unknown as Record<string, unknown>)[field] = override[field];
    }
  }
  return result;
}

/** 取配置对象里显式设置过的字段（`undefined` 视为未设置）。 */
export function overriddenFieldsOf(
  override: GroupConfigOverride,
): Array<keyof GroupConfigOverride> {
  return PERSISTED_CONFIG_FIELDS.filter(
    (field) => override[field] !== undefined,
  );
}

/** 从种子默认配置里摘出指定字段（全局「恢复本页继承」回落用）。 */
export function fieldsFromConfig(
  config: EffectiveGroupConfig,
  fields: readonly (keyof GroupConfigOverride)[],
): GroupConfigOverride {
  const result: GroupConfigOverride = { groupId: DEFAULT_GROUP_ID };
  for (const field of fields) {
    if (field in config) {
      (result as unknown as Record<string, unknown>)[field] = (
        config as unknown as Record<string, unknown>
      )[field];
    }
  }
  return result;
}

/** 覆盖率总览里字段的展示顺序：按持久化清单（SQL 在前、扩展在后）。 */
export const PERSISTED_FIELD_ORDER: readonly (keyof GroupConfigOverride)[] =
  PERSISTED_CONFIG_FIELDS;

export function cloneConfig(config: EffectiveGroupConfig): EffectiveGroupConfig {
  const clone = { ...config, escalationSteps: [...config.escalationSteps] };
  for (const field of ACTION_FIELDS) {
    clone[field] = { ...config[field] };
  }
  for (const field of LIST_FIELDS) {
    clone[field] = [...config[field]];
  }
  return clone;
}

/** 把局部覆盖叠到一份完整配置上；没设置（或动作集合无效）的字段沿用 `base`。 */
export function applyOverride(
  base: EffectiveGroupConfig,
  override: GroupConfigOverride,
): EffectiveGroupConfig {
  const result: EffectiveGroupConfig = {
    ...base,
    ...(slimOverride(override) as Partial<EffectiveGroupConfig>),
  };
  for (const field of ACTION_FIELDS) {
    result[field] = normalizePunishActions(override[field]) ?? base[field];
  }
  return result;
}

/** 本次覆盖里是否包含任一指定字段。 */
export function hasAnyField(
  override: GroupConfigOverride,
  fields: readonly (keyof GroupConfigOverride)[],
): boolean {
  return fields.some((field) => override[field] !== undefined);
}

/**
 * 读 `group_settings` 的一行值：**只接受 JSON 编码**。
 *
 * 不是合法 JSON 时返回 `undefined`，由调用方跳过该行（早期版本直接写入裸字符串，
 * 必须先用一次性迁移转成 JSON 才会生效）。
 */
export function parseSettingValue(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** 把 `group_settings` 里的一行写成类型安全的覆盖字段。 */
export function applySettingField(
  target: GroupConfigOverride,
  key: string,
  value: unknown,
): boolean {
  switch (key) {
    case "punishActions":
    case "floodActions":
    case "adActions": {
      const actions = normalizePunishActions(value);
      if (actions === undefined) {
        return false;
      }
      target[key] = actions;
      return true;
    }
    case "floodMaxMessages":
    case "floodWindowSeconds":
    case "floodMaxRepeats":
    case "adNewcomerDays":
    case "escalationDays":
    case "joinRemindHours": {
      if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
        return false;
      }
      target[key] = value;
      return true;
    }
    case "escalationSteps": {
      if (
        !isStringArray(value) ||
        value.length === 0 ||
        !value.every((step) => /^(?:warn|kick|[1-9]\d*)$/u.test(step))
      ) {
        return false;
      }
      target.escalationSteps = value;
      return true;
    }
    case "floodEnabled":
    case "blockLinks":
    case "blockGroupNumbers":
    case "blockCards":
    case "escalationEnabled":
    case "joinRequireClass":
    case "joinRequireName":
    case "joinRequireListed":
    case "joinReviewOpinion":
    case "notifyAutoApproved":
    case "welcomeButtons":
    case "welcomeEnabled": {
      if (typeof value !== "boolean") {
        return false;
      }
      target[key] = value;
      return true;
    }
    case "groupRulesText":
    case "welcomeMessage": {
      if (typeof value !== "string") {
        return false;
      }
      target[key] = value;
      return true;
    }
    case "schedules": {
      const schedules = normalizeSchedules(value);
      if (schedules === undefined) {
        return false;
      }
      target.schedules = schedules;
      return true;
    }
    case "joinDecision": {
      if (!isJoinDecisionMode(value)) {
        return false;
      }
      target.joinDecision = value;
      return true;
    }
    case "joinAnswerPattern": {
      if (typeof value !== "string") {
        return false;
      }
      target.joinAnswerPattern = value;
      return true;
    }
    case "keywordExceptions":
    case "regexRules":
    case "userWhitelist":
    case "allowedHosts":
    case "allowColleges":
    case "denyColleges":
    case "allowYears":
    case "denyYears": {
      if (!isStringArray(value)) {
        return false;
      }
      target[key] = value;
      return true;
    }
    default:
      return false;
  }
}

/** 读回保存的时段；有一段不合法就整份不认，免得只生效一半。 */
function normalizeSchedules(value: unknown): RuleSchedule[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const schedules: RuleSchedule[] = [];
  for (const item of value as unknown[]) {
    const { start, end, days, set } = (item ?? {}) as Record<string, unknown>;
    const rules = normalizeScheduledRules(set);
    if (
      !isClockTime(start) ||
      !isClockTime(end) ||
      !Array.isArray(days) ||
      !days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6) ||
      rules === undefined
    ) {
      return undefined;
    }
    schedules.push({ start, end, days: days as number[], set: rules });
  }
  return schedules;
}

function normalizeScheduledRules(value: unknown): ScheduledRules | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const rules: GroupConfigOverride = { groupId: "" };
  for (const [field, item] of Object.entries(value)) {
    if (!isScheduleField(field)) {
      return undefined;
    }
    // 这两项平时存在 `group_configs` 的列里，不归 `applySettingField` 管
    if (field === "wordFilterEnabled" && typeof item === "boolean") {
      rules.wordFilterEnabled = item;
    } else if (
      field === "muteDurationSeconds" &&
      Number.isInteger(item) &&
      (item as number) > 0
    ) {
      rules.muteDurationSeconds = item as number;
    } else if (!applySettingField(rules, field, item)) {
      return undefined;
    }
  }
  const { groupId: _, ...scheduled } = rules;
  return scheduled;
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function isJoinDecisionMode(value: unknown): value is JoinDecisionMode {
  return (Object.values(JoinDecisionMode) as unknown[]).includes(value);
}
