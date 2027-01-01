import type { GroupConfigOverride } from "./groupConfigCore.js";

/** 群规则的字段名、中文名、子卡归属与各类上限（纯数据，不依赖卡片）。 */

/** 单条关键词长度上限（指令层与管理面**共用**这一个来源；太长会挤爆按钮）。 */
export const RULE_KEYWORD_MAX_LENGTH = 50;

/** §B1 正则单条上限 / 列表条数上限（防御 ReDoS 与卡片过长）。 */
export const RULE_REGEX_MAX_LENGTH = 200;

export const RULE_LIST_MAX_COUNT = 50;

/** 「看群规」内容的长度上限：要能在一张卡片里发完。 */
export const GROUP_RULES_MAX_LENGTH = 1_500;

/** 关键词子卡每页条数（每行一个关键词 + 删除按钮，受 5 行键盘上限约束）。 */
export const RULE_KEYWORD_PAGE_SIZE = 3;

/** 学院点选每页条数：一行一个学院名，另外 3 行是模式 + 翻页、年级、恢复 + 返回（键盘上限 5 行）。 */
export const RULE_COLLEGE_PAGE_SIZE = 2;

export type RuleField = keyof GroupConfigOverride;

export type RulePanelId =
  | "toggle"
  | "decision"
  | "punish"
  | "keyword"
  | "regex"
  | "roster"
  | "welcome"
  | "guard"
  | "more";

/** 子卡 ID 的归一化（兼容旧按钮里的 `decision` / `keywords` / `punish` 写法）。 */
export function normalizeRulePanel(panel: string | undefined): RulePanelId {
  switch ((panel ?? "").toLowerCase()) {
    case "keyword":
    case "keywords":
      return "keyword";
    // §B1：正则 + 用户白名单独立子卡
    case "regex":
    case "regexrules":
    case "whitelist":
    case "userwhitelist":
    case "正则":
    case "白名单":
      return "regex";
    case "roster":
    case "college":
    case "year":
      return "roster";
    case "decision":
    case "join":
      return "decision";
    case "punish":
      return "punish";
    // §H5 迎新（仅群内）
    case "welcome":
    case "迎新":
      return "welcome";
    case "guard":
    case "刷屏广告":
      return "guard";
    case "more":
      return "more";
    default:
      return "toggle";
  }
}

/** 每张子卡的字段白名单：`resetPage` 只允许清这些字段，防止伪造按钮清掉别的。 */
export const RULE_PANEL_FIELDS: Record<RulePanelId, readonly RuleField[]> = {
  toggle: ["wordFilterEnabled", "joinAuditEnabled", "exportEnabled"],
  decision: [
    "joinDecision",
    "joinRequireClass",
    "joinRequireName",
    "joinRequireListed",
  ],
  punish: ["punishActions", "muteDurationSeconds"],
  keyword: ["keywords", "keywordExceptions"],
  regex: ["regexRules", "userWhitelist"],
  roster: ["allowColleges", "denyColleges", "allowYears", "denyYears"],
  more: [
    "enabled",
    "autoApproveJoin",
    "notifyAutoApproved",
    "joinReviewOpinion",
    "warningMessage",
    "joinRemindHours",
    "joinAnswerPattern",
    "rawMessageRetentionDays",
  ],
  welcome: [
    "welcomeEnabled",
    "welcomeMessage",
    "welcomeButtons",
    "groupRulesText",
  ],
  guard: [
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
  ],
};

/** 字段 → 按钮 / 正文里的中文名。 */
export const RULE_FIELD_LABELS: Record<RuleField, string> = {
  groupId: "",
  enabled: "机器人启用",
  joinAuditEnabled: "入群审核",
  autoApproveJoin: "自动通过",
  keywords: "关键词",
  keywordExceptions: "例外词",
  regexRules: "正则规则",
  userWhitelist: "用户白名单",
  wordFilterEnabled: "关键词过滤",
  exportEnabled: "导出功能",
  rawMessageRetentionDays: "消息保留天数",
  muteDurationSeconds: "禁言时长",
  warningMessage: "警告文案",
  punishActions: "违规处理动作",
  floodEnabled: "刷屏处理",
  floodMaxMessages: "刷屏条数",
  floodWindowSeconds: "刷屏时间",
  floodMaxRepeats: "重复次数",
  floodActions: "刷屏后",
  blockLinks: "拦截外部链接",
  blockGroupNumbers: "拦截群号",
  blockCards: "拦截分享卡片",
  allowedHosts: "允许网址",
  adNewcomerDays: "仅检查新成员",
  adActions: "发广告后",
  escalationEnabled: "屡犯加重",
  escalationDays: "屡犯统计天数",
  escalationSteps: "各次违规的处理方式",
  joinDecision: "入群决策",
  joinRequireClass: "要求班级",
  joinRequireName: "要求姓名",
  joinRequireListed: "要求在名单中",
  joinRemindHours: "申请超时提醒",
  joinAnswerPattern: "回答正则",
  joinReviewOpinion: "审核意见",
  notifyAutoApproved: "通知自动通过",
  allowColleges: "允许学院",
  denyColleges: "禁止学院",
  allowYears: "允许年级",
  denyYears: "禁止年级",
  welcomeEnabled: "迎新",
  welcomeMessage: "欢迎语",
  welcomeButtons: "欢迎卡按钮",
  groupRulesText: "群规内容",
  schedules: "时段规则",
};

/** 覆盖率总览里的短名（一行要塞多个字段）。 */
const RULE_FIELD_SHORT_LABELS: Partial<Record<RuleField, string>> = {
  enabled: "启用",
  joinAuditEnabled: "入群",
  autoApproveJoin: "自动",
  keywords: "关键词",
  keywordExceptions: "例外词",
  regexRules: "正则",
  userWhitelist: "白名单",
  wordFilterEnabled: "过滤",
  exportEnabled: "导出",
  muteDurationSeconds: "禁言",
  warningMessage: "警告",
  punishActions: "处罚动作",
  joinDecision: "决策",
  joinRequireClass: "班级",
  joinRequireName: "姓名",
  joinRequireListed: "名单",
  joinRemindHours: "超时提醒",
  joinAnswerPattern: "正则",
  joinReviewOpinion: "意见",
  notifyAutoApproved: "通知",
  allowColleges: "学院白",
  denyColleges: "学院黑",
  allowYears: "年级白",
  denyYears: "年级黑",
  welcomeEnabled: "迎新",
  welcomeMessage: "欢迎语",
};

export function ruleFieldLabel(field: string): string {
  return RULE_FIELD_LABELS[field as RuleField] ?? field;
}

export function ruleFieldShortLabel(field: RuleField): string {
  return RULE_FIELD_SHORT_LABELS[field] ?? ruleFieldLabel(field);
}

/**
 * 规则值的中文名（回调提示用）：**面板按钮上怎么写，这里就怎么写**。
 *
 * 真机上出现过 `已更新：入群决策 = approve_on_match` 这种「给程序员看」的提示，
 * 点按钮的人得自己去猜 `approve_on_match` 是哪个选项；这里统一翻成面板上的词。
 */
const RULE_VALUE_LABELS: Record<string, string> = {
  on: "开",
  off: "关",
  manual: "人工",
  approve_on_match: "命中通过",
  reject_on_match: "命中拒绝",
  auto_approve: "全自动",
  reject_on_mismatch: "未命中拒绝",
};

export function ruleValueLabel(field: string, value: string): string {
  const known = RULE_VALUE_LABELS[value];
  if (known) {
    return known;
  }
  const seconds = Number.parseInt(value, 10);
  if (field !== "muteDurationSeconds" || !(seconds > 0)) {
    return value;
  }
  if (seconds % 3600 === 0) {
    return `${seconds / 3600} 小时`;
  }
  return seconds % 60 === 0 ? `${seconds / 60} 分钟` : `${seconds} 秒`;
}

/** 名单筛选的模式：白名单（允许）/ 黑名单（禁止）。 */
export type RosterMode = "allow" | "deny";

/** 每种模式对应的学院 / 年级字段。 */
export const ROSTER_FIELDS = {
  allow: { college: "allowColleges", year: "allowYears" },
  deny: { college: "denyColleges", year: "denyYears" },
} as const satisfies Record<RosterMode, Record<string, RuleField>>;

type RosterField = (typeof ROSTER_FIELDS)[RosterMode]["college" | "year"];

export function isRosterField(field: string): field is RosterField {
  return (RULE_PANEL_FIELDS.roster as readonly string[]).includes(field);
}
