/** 群规则的展示文案、按钮与取值解析（指令层与管理 API 共用）。 */

import type { CardButton, CardButtonStyle } from "../../bot/cardTemplate.js";
import {
  CLEAR_WORDS,
  normalize,
  parseDuration,
  parseListItems,
  parseToggle,
  viewButton,
} from "../../bot/commandKit.js";
import type { KeyboardModal } from "../../infra/qq/qqOfficial.js";
import {
  JoinDecisionMode,
  type JoinDecisionMode as JoinDecisionModeType,
} from "../../kernel/enums.js";
import {
  DEFAULT_GROUP_ID,
  type EffectiveGroupConfig,
  type GroupConfigOverride,
  type GroupConfigStore,
} from "./groupConfig.js";
import {
  describePunishActions,
  PUNISH_ACTION_KEYS,
  PUNISH_ACTION_LABELS,
  type PunishActionKey,
  type PunishActions,
} from "./groupConfigCore.js";

/** 关键词单条上限（与卡片标准一致：太长会挤爆按钮）。 */
/** 单条关键词长度上限（指令层与管理面**共用**这一个来源）。 */
export const RULE_KEYWORD_MAX_LENGTH = 50;

/** §B1 正则单条上限 / 列表条数上限（防御 ReDoS 与卡片过长）。 */
export const RULE_REGEX_MAX_LENGTH = 200;

export const RULE_LIST_MAX_COUNT = 50;

/** 规则「恢复继承」类二次确认弹窗。 */
export function confirmRuleResetModal(scope: string): KeyboardModal {
  return {
    content: `确认恢复继承？将清除「${scope}」的本群覆盖，改回继承上级规则。`,
    confirmText: "确认恢复",
    cancelText: "取消",
  };
}

/** 规则子卡里的开关项。 */
export interface RuleToggleSpec {
  field: keyof GroupConfigOverride;
  label: string;
  panel: string;
  value: boolean;
}

/** 子卡 ID 的归一化（兼容旧按钮里的 `decision` / `keywords` / `punish` 写法）。 */
export type RulePanelId =
  | "toggle"
  | "decision"
  | "punish"
  | "keyword"
  | "regex"
  | "roster"
  | "welcome"
  | "more";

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
    case "more":
      return "more";
    default:
      return "toggle";
  }
}

/** 每张子卡的字段白名单：`resetPage` 只允许清这些字段，防止伪造按钮清掉别的。 */
export const RULE_PANEL_FIELDS: Record<RulePanelId, readonly (keyof GroupConfigOverride)[]> = {
  toggle: ["wordFilterEnabled", "joinAuditEnabled", "exportEnabled"],
  decision: ["joinDecision"],
  punish: ["punishActions", "muteDurationSeconds"],
  keyword: ["keywords"],
  regex: ["regexRules", "userWhitelist"],
  roster: ["allowColleges", "denyColleges", "allowYears", "denyYears"],
  more: [
    "enabled",
    "autoApproveJoin",
    "notifyAutoApproved",
    "joinReviewOpinion",
    "warningMessage",
    "joinAnswerPattern",
    "rawMessageRetentionDays",
  ],
  welcome: ["welcomeEnabled", "welcomeMessage"],
};

/** 关键词子卡每页条数（每行一个关键词 + 删除按钮，受 5 行键盘上限约束）。 */
export const RULE_KEYWORD_PAGE_SIZE = 3;

/** 学院点选每页条数（一行一个学院名，留出行给模式切换与翻页）。 */
export const RULE_COLLEGE_PAGE_SIZE = 4;

/** 字段 → 按钮 / 正文里的中文名。 */
export const RULE_FIELD_LABELS: Record<keyof GroupConfigOverride, string> = {
  groupId: "",
  enabled: "机器人启用",
  joinAuditEnabled: "入群审核",
  autoApproveJoin: "自动通过",
  keywords: "关键词",
  regexRules: "正则规则",
  userWhitelist: "用户白名单",
  wordFilterEnabled: "关键词过滤",
  exportEnabled: "导出功能",
  rawMessageRetentionDays: "消息保留天数",
  muteDurationSeconds: "禁言时长",
  warningMessage: "警告文案",
  punishActions: "违规处理动作",
  joinDecision: "入群决策",
  joinRequireClass: "要求班级",
  joinRequireName: "要求姓名",
  joinAnswerPattern: "回答正则",
  joinReviewOpinion: "审核意见",
  notifyAutoApproved: "通知自动通过",
  allowColleges: "允许学院",
  denyColleges: "禁止学院",
  allowYears: "允许年级",
  denyYears: "禁止年级",
  welcomeEnabled: "迎新",
  welcomeMessage: "欢迎语",
};

/** 覆盖率总览里的短名（一行要塞多个字段）。 */
export const RULE_FIELD_SHORT_LABELS: Partial<Record<keyof GroupConfigOverride, string>> = {
  enabled: "启用",
  joinAuditEnabled: "入群",
  autoApproveJoin: "自动",
  keywords: "关键词",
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
  return RULE_FIELD_LABELS[field as keyof GroupConfigOverride] ?? field;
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
  if (field === "muteDurationSeconds") {
    const seconds = Number.parseInt(value, 10);
    if (Number.isFinite(seconds) && seconds > 0) {
      if (seconds % 3600 === 0) {
        return `${seconds / 3600} 小时`;
      }
      if (seconds % 60 === 0) {
        return `${seconds / 60} 分钟`;
      }
      return `${seconds} 秒`;
    }
  }
  return value;
}

export function ruleFieldShortLabel(field: keyof GroupConfigOverride): string {
  return RULE_FIELD_SHORT_LABELS[field] ?? ruleFieldLabel(field);
}

/** 开关按钮：标签显示**当前状态**（点击后切换）。 */
export function ruleToggleButton(
  id: string,
  label: string,
  groupId: string,
  field: string,
  enabled: boolean,
  panel: string,
): CardButton {
  const button = viewButton(
    id,
    `${label} ${enabled ? "开" : "关"}`,
    "rules",
    "toggle",
    groupId,
    field,
    enabled ? "off" : "on",
    panel,
  );
  return enabled ? { ...button, style: 4 as CardButtonStyle } : button;
}

/** 枚举按钮：`● ` 标当前值（样式 4 高亮）。 */
export function ruleChoiceButton(
  id: string,
  label: string,
  groupId: string,
  field: string,
  value: string,
  current: boolean,
  panel: string,
): CardButton {
  const button = viewButton(
    id,
    `${current ? "● " : ""}${label}`,
    "rules",
    "toggle",
    groupId,
    field,
    value,
    panel,
  );
  return current ? { ...button, style: 4 as CardButtonStyle } : button;
}

export function isRosterField(
  field: string,
): field is "allowColleges" | "denyColleges" | "allowYears" | "denyYears" {
  return (
    field === "allowColleges" ||
    field === "denyColleges" ||
    field === "allowYears" ||
    field === "denyYears"
  );
}

/**
 * 名单子卡的白/黑名单切换按钮：用 `panelPage` 打开同一子卡的另一个模式。
 *
 * 不能用 `toggle`——那是「设置某字段」的回调，`/rules set` 里没有 `rosterMode` 字段。
 */
export function rosterModeButton(
  id: string,
  label: string,
  groupId: string,
  mode: "allow" | "deny",
  current: boolean,
): CardButton {
  const button = viewButton(
    id,
    `${current ? "● " : ""}${label}`,
    "rules",
    "panelPage",
    groupId,
    "roster",
    1,
    mode,
  );
  return current ? { ...button, style: 4 as CardButtonStyle } : button;
}

/** 关键词删除按钮标签：受 10 字上限约束，过长时截断（完整值由回调参数携带）。 */
export function ruleDeleteLabel(keyword: string): string {
  const max = 8;
  const text = keyword.length > max ? `${keyword.slice(0, max)}…` : keyword;
  return `删 ${text}`;
}

export const RULE_FIELDS_HELP = [
  "  keywords 广告,刷屏 / keywords clear",  "  warning <文案> / warning clear",
  "  muteDuration <秒>",
  "  wordFilter on|off",
  "  joinAudit on|off",
  "  autoApprove on|off",
  "  export on|off",
  "  enabled on|off",
  "  punish 警告,撤回,禁言                  违规处理（**多选**；none = 全关；不自动踢人）",
  "  joinDecision manual|auto_approve|approve_on_match|reject_on_match|reject_on_mismatch",
  "  joinRequireClass on|off               入群答案必须包含班级库中的班级",
  "  joinRequireName on|off                入群答案必须包含姓名",
  "  joinAnswerPattern <正则> / clear      入群答案必须匹配的额外正则",
  "  joinReviewOpinion on|off              人工审核时是否给出审核意见",
  "  notifyAutoApproved on|off             机器人自动通过/拒绝的申请是否也推送给审核员",
  "  welcome on|off                        新成员加入时是否在群内 @ 他并发出欢迎卡",
  "  welcomeMessage <文案>                 欢迎语；用 {成员} 代表 @ 该成员（清空 = 恢复默认）",
  "  allowColleges / denyColleges <学院列表>   学院白/黑名单（clear 清空）",
  "  allowYears / denyYears <年级列表>     年级白/黑名单（22/23/…，clear 清空）",
  "  rawMessageRetentionDays <天数>        原始消息保留天数（0 = 不保留，clear 归零）",
];

export const RULES_SET_USAGE = [
  "用法：/rules set <字段> <值>",
  "字段：",
  ...RULE_FIELDS_HELP,
  "私信中使用：/rules set <group_openid> <字段> <值>",
].join("\n");

/** `/rules add keyword` 的用法（关键词逐条增删，§C）。 */
export const RULES_ADD_USAGE = [
  "用法：/rules add keyword <词>",
  "      /rules add regex <正则>          消息侧正则（§B1，命中与关键词同一条处罚管道）",
  "      /rules add whitelist <QQ号|#短码|userId>   用户白名单（豁免关键词 / 正则判断）",
  "私信：/rules add <群号|#群短码> <keyword|regex|whitelist> <值>",
  "全局：/rules add all <字段> <值>（仅超管）",
  `关键词会 trim、去重、按字典序保存，单条不超过 ${RULE_KEYWORD_MAX_LENGTH} 字；`,
  "正则会校验合法性、单条不超过 200 字；白名单按用户解析成内部 id。",
].join("\n");

export const RULES_DEL_USAGE = [
  "用法：/rules del keyword <词>",
  "      /rules del regex <序号|正则>     删除一条正则（序号见规则子卡）",
  "      /rules del whitelist <QQ号|#短码|userId>   移出用户白名单",
  "私信：/rules del <群号|#群短码> <keyword|regex|whitelist> <值>",
  "全局：/rules del all <字段> <值>（仅超管）",
].join("\n");

export const GLOBAL_RULES_SET_USAGE = [
  "用法：/rules set all <字段> <值>（仅超级管理员）",
  "字段：",
  ...RULE_FIELDS_HELP,
].join("\n");

export const GLOBAL_RULES_DENIED =
  "权限不足：全局规则仅超级管理员可以查看与修改。";

/** 原始消息保留天数：`-1` = 永久保留，`0` = 不保存，其余必须是非负整数。 */
export function parseRetentionDays(field: string, value: string): number {
  const trimmed = value.trim();
  if (trimmed === "-1") {
    return -1;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!/^\d+$/u.test(trimmed) || !Number.isFinite(parsed)) {
    throw new Error(`${field} 需要 -1（永久保留）、0（不保存）或正整数（天）`);
  }
  return parsed;
}

export function formatEffectiveConfig(
  config: EffectiveGroupConfig,
  header: string,
): string {
  const keywords =
    config.keywords.length > 0 ? config.keywords.join("、") : "（未配置）";
  return [
    header,
    `启用：${config.enabled}`,
    `关键词过滤：${config.wordFilterEnabled}`,
    `关键词：${keywords}`,
    `违规处理：${describePunishActions(config.punishActions)}`,
    `入群审核：${config.joinAuditEnabled}`,
    `入群决策：${config.joinDecision}`,
    `入群要求：班级 ${config.joinRequireClass} · 姓名 ${config.joinRequireName}${
      config.joinAnswerPattern ? ` · 正则 /${config.joinAnswerPattern}/` : ""
    }`,
    `审核意见：${config.joinReviewOpinion}`,
    `自动通过：${config.autoApproveJoin}`,
    `自动处理也通知：${config.notifyAutoApproved}`,
    `导出功能：${config.exportEnabled}`,
    `警告文案：${config.warningMessage}`,
    `禁言时长：${config.muteDurationSeconds} 秒`,
    `允许学院：${config.allowColleges.length > 0 ? config.allowColleges.join("、") : "（不限）"}`,
    `禁止学院：${config.denyColleges.length > 0 ? config.denyColleges.join("、") : "（无）"}`,
    `允许年级：${config.allowYears.length > 0 ? config.allowYears.join("、") : "（不限）"}`,
    `禁止年级：${config.denyYears.length > 0 ? config.denyYears.join("、") : "（无）"}`,
  ].join("\n");
}

export function parseRuleSetting(
  groupId: string,
  field: string,
  value: string,
  configStore: GroupConfigStore,
): GroupConfigOverride {
  const cleared = CLEAR_WORDS.has(value.toLowerCase());
  const key = normalize(field);
  if (key === "keywords" || key === "keyword" || key === "关键词") {
    return {
      groupId,
      keywords: cleared
        ? []
        : value
            .split(/[,，、\s]+/u)
            .map((item) => item.trim())
            .filter((item) => item.length > 0),
    };
  }
  switch (key) {
    case "warning":
    case "warningmessage":
    case "警告":
    case "警告文案":
      return {
        groupId,
        warningMessage: cleared
          ? groupId === DEFAULT_GROUP_ID
            ? configStore.builtinDefault.warningMessage
            : configStore.default.warningMessage
          : value,
      };
    case "muteduration":
    case "mutedurationseconds":
    case "mute":
    case "禁言时长":
      return { groupId, muteDurationSeconds: parseDuration(value) };
    case "autoapprove":
    case "autoapprovejoin":
    case "自动通过":
      return { groupId, autoApproveJoin: parseToggle(field, value) };
    case "joinaudit":
    case "joinauditenabled":
    case "入群审核":
      return { groupId, joinAuditEnabled: parseToggle(field, value) };
    case "wordfilter":
    case "wordfilterenabled":
    case "关键词过滤":
      return { groupId, wordFilterEnabled: parseToggle(field, value) };
    case "export":
    case "exportenabled":
    case "导出":
      return { groupId, exportEnabled: parseToggle(field, value) };
    case "enabled":
    case "启用":
      return { groupId, enabled: parseToggle(field, value) };
    // §B2 多选重构：`/rules set punish 警告,撤回,禁言`（中英文动作名都认，`none`/`清空` = 不处理）
    case "punishactions":
    case "punish":
    case "处罚":
    case "违规处理":
      return { groupId, punishActions: parsePunishActions(value) };
    case "joindecision":
    case "入群决策":
      return { groupId, joinDecision: parseJoinDecision(value) };
    case "joinrequireclass":
    case "requireclass":
    case "要求班级":
      return { groupId, joinRequireClass: parseToggle(field, value) };
    case "joinrequirename":
    case "requirename":
    case "要求姓名":
      return { groupId, joinRequireName: parseToggle(field, value) };
    case "joinanswerpattern":
    case "answerpattern":
    case "入群正则":
      return {
        groupId,
        joinAnswerPattern: cleared ? "" : requireValidRegex(value, "入群答案正则"),
      };
    case "joinreviewopinion":
    case "审核意见":
      return { groupId, joinReviewOpinion: parseToggle(field, value) };
    case "notifyautoapproved":
    case "autonotify":
    case "通知自动通过":
    case "通知自动处理":
      return { groupId, notifyAutoApproved: parseToggle(field, value) };
    // §H5 迎新（仅群内）：`{成员}` 占位在发送时替换成 @ 该成员
    case "welcome":
    case "welcomeenabled":
    case "迎新":
      return { groupId, welcomeEnabled: parseToggle(field, value) };
    case "welcomemessage":
    case "welcomewords":
    case "欢迎语":
      return {
        groupId,
        welcomeMessage: cleared
          ? groupId === DEFAULT_GROUP_ID
            ? configStore.builtinDefault.welcomeMessage
            : configStore.default.welcomeMessage
          : value,
      };
    case "allowcolleges":
    case "允许学院":
    case "学院白名单":
      return { groupId, allowColleges: cleared ? [] : parseListItems(value) };
    case "denycolleges":
    case "禁止学院":
    case "不允许学院":
    case "学院黑名单":
      return { groupId, denyColleges: cleared ? [] : parseListItems(value) };
    case "allowyears":
    case "允许年级":
    case "年级白名单":
      return { groupId, allowYears: cleared ? [] : parseListItems(value) };
    case "denyyears":
    case "禁止年级":
    case "不允许年级":
    case "年级黑名单":
      return { groupId, denyYears: cleared ? [] : parseListItems(value) };
    case "rawmessageretentiondays":
    case "messageretention":
    case "消息保留天数":
      return {
        groupId,
        rawMessageRetentionDays: cleared ? 0 : parseRetentionDays(field, value),
      };
    // §B1 消息侧正则规则：逗号 / 顿号 / 空格分隔；每条都必须是合法正则
    case "regexrules":
    case "regex":
    case "正则":
    case "正则规则":
      return {
        groupId,
        regexRules: cleared ? [] : parseRegexRules(value),
      };
    // §B1 用户白名单：逗号 / 顿号 / 空格分隔的 QQ号 / #短码 / userId
    case "userwhitelist":
    case "whitelist":
    case "白名单":
    case "用户白名单":
      return {
        groupId,
        userWhitelist: cleared ? [] : parseListItems(value),
      };
    default:
      throw new Error(`未知字段：${field}`);
  }
}

/**
 * §B1 正则规则列表。
 *
 * 多条用**顿号 / 换行**分隔（不用逗号/空格，避免把 `a{1,3}` 这类正则拆坏）；
 * 每条先做长度上限与正则合法性校验，任一条不合法就整体拒绝（不静默丢弃）。
 * 含顿号的正则请用 `/rules add regex <pattern>` 逐条添加。
 */
export function parseRegexRules(value: string): string[] {
  const patterns = value
    .split(/[、\n]+/u)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (patterns.length === 0) {
    throw new Error("正则规则不能为空（清空请用 clear）");
  }
  if (patterns.length > RULE_LIST_MAX_COUNT) {
    throw new Error(`正则规则最多 ${RULE_LIST_MAX_COUNT} 条`);
  }
  for (const pattern of patterns) {
    if (pattern.length > RULE_REGEX_MAX_LENGTH) {
      throw new Error(`单条正则不能超过 ${RULE_REGEX_MAX_LENGTH} 个字符`);
    }
    requireValidRegex(pattern, "内容审核正则");
  }
  return patterns;
}

/**
 * 解析违规处理动作（§B2 多选）：`警告,撤回,禁言` / `warn recall mute` / `警告、撤回` 都认。
 *
 * - 空 / `none` / `off` / `无` / `不处理` → 五个动作全关（什么都不做）；
 * - 未知动作直接报错，不静默丢弃（避免"设置成功但没生效"）。
 */
export function parsePunishActions(value: string): PunishActions {
  const raw = value.trim();
  const actions: PunishActions = {
    warn: false,
    recall: false,
    mute: false,
    kick: false,
    blacklist: false,
  };
  if (raw.length === 0) {
    throw new Error(`违规处理动作不能为空；可选：${punishActionHelp()}`);
  }
  if (["none", "off", "无", "不处理", "清空"].includes(raw.toLowerCase())) {
    return actions;
  }
  const tokens = raw
    .split(/[\s,，、|/]+/u)
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.length > 0);
  const aliases: Record<string, PunishActionKey> = {
    warn: "warn",
    warning: "warn",
    警告: "warn",
    提醒: "warn",
    recall: "recall",
    撤回: "recall",
    mute: "mute",
    禁言: "mute",
    kick: "kick",
    remove: "kick",
    踢出: "kick",
    移出: "kick",
    blacklist: "blacklist",
    black: "blacklist",
    拉黑: "blacklist",
    黑名单: "blacklist",
  };
  for (const token of tokens) {
    const key = aliases[token];
    if (!key) {
      throw new Error(
        `未知的违规处理动作「${token}」；可选：${punishActionHelp()}`,
      );
    }
    actions[key] = true;
  }
  return actions;
}

function punishActionHelp(): string {
  return PUNISH_ACTION_KEYS.map((key) => PUNISH_ACTION_LABELS[key]).join("/");
}

export function parseJoinDecision(value: string): JoinDecisionModeType {
  const normalized = value.trim().toLowerCase();
  const aliases: Record<string, JoinDecisionMode> = {
    manual: JoinDecisionMode.Manual,
    "人工": JoinDecisionMode.Manual,
    "人工审核": JoinDecisionMode.Manual,
    auto: JoinDecisionMode.AutoApprove,
    auto_approve: JoinDecisionMode.AutoApprove,
    "自动通过": JoinDecisionMode.AutoApprove,
    approve_on_match: JoinDecisionMode.ApproveOnMatch,
    "命中通过": JoinDecisionMode.ApproveOnMatch,
    reject_on_match: JoinDecisionMode.RejectOnMatch,
    "命中拒绝": JoinDecisionMode.RejectOnMatch,
    reject_on_mismatch: JoinDecisionMode.RejectOnMismatch,
    "未命中拒绝": JoinDecisionMode.RejectOnMismatch,
  };
  const parsed = aliases[normalized];
  if (!parsed) {
    throw new Error(
      "入群决策需要 manual / auto_approve / approve_on_match / reject_on_match / reject_on_mismatch",
    );
  }
  return parsed;
}

/**
 * 正则合法性校验（内容审核正则与入群答案正则共用）。
 *
 * - 编译标志与引擎一致：`iu`（引擎默认不区分大小写；`u` 缺了会让 `\p{Han}` 这类写法失效）；
 * - `label` 由调用方给，避免内容审核正则报错写成「入群正则不合法」（真机踩过）；
 * - 常见写法错误翻成中文提示（`(?i)` 是 PCRE/Python 的写法，JS 不支持），
 *   后面仍附上 V8 原文（含 pattern 本身，方便当场对照修改）。
 */
export function requireValidRegex(
  value: string,
  label = "入群答案正则",
): string {
  try {
    new RegExp(value, "iu");
    return value;
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const hint = regexSyntaxHint(value, raw);
    throw new Error(
      hint.length > 0 ? `${label}不合法：${hint}；原始报错：${raw}` : `${label}不合法：${raw}`,
    );
  }
}

/** 把最常见的几种正则写法错误翻成中文（命中不了就返回空串，只报 V8 原文）。 */
function regexSyntaxHint(pattern: string, rawError: string): string {
  if (/Invalid group/u.test(rawError) && /\(\?[a-zA-Z-]/u.test(pattern)) {
    return "JS 正则不支持内联标志（如 (?i)），直接去掉即可 —— 匹配默认就不区分大小写";
  }
  if (/Nothing to repeat/u.test(rawError)) {
    return "量词前面没有可重复的内容：想匹配字面量 + * ? 请转义成 \\+ \\* \\?";
  }
  if (/Unterminated group|Unmatched '\)'|Lone quantifier brackets/u.test(rawError)) {
    return "括号没有配平";
  }
  if (/Invalid escape|Invalid Unicode escape/u.test(rawError)) {
    return "转义写法不合法（注意 \\p{...} 这类要配合 u 模式，本项目已默认开启）";
  }
  return "";
}
