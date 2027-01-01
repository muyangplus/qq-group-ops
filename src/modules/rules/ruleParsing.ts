import {
  CLEAR_WORDS,
  MAX_MUTE_DURATION_SECONDS,
  normalize,
  parseDuration,
  parseListItems,
  parseToggle,
} from "../../bot/commandKit.js";
import { formatError } from "../../kernel/errors.js";
import { JoinDecisionMode } from "../../kernel/enums.js";
import type { GroupConfigStore } from "./groupConfig.js";
import {
  DEFAULT_GROUP_ID,
  ESCALATION_KICK,
  ESCALATION_MAX_STEPS,
  ESCALATION_WARN,
  type GroupConfigOverride,
  PUNISH_ACTION_KEYS,
  PUNISH_ACTION_LABELS,
  type PunishActionKey,
  type PunishActions,
} from "./groupConfigCore.js";
import { normalizeAllowedHost } from "./linkHosts.js";
import { isRunawayRegex } from "./regexCost.js";
import {
  describeScheduleTime,
  isClockTime,
  isScheduleField,
  type RuleSchedule,
  SCHEDULE_MAX_COUNT,
  type ScheduledRules,
  schedulesOverlap,
} from "./ruleSchedules.js";
import {
  GROUP_RULES_MAX_LENGTH,
  RULE_LIST_MAX_COUNT,
  RULE_REGEX_MAX_LENGTH,
  ruleFieldLabel,
} from "./ruleFields.js";

/** `/rules set <字段> <值>` 的取值解析（指令层与管理 API 共用）。 */

interface SettingInput {
  groupId: string;
  /** 用户写的字段名原文，只用于报错。 */
  field: string;
  value: string;
  /** 值是不是「清空」类词（`clear` / `清空` / `默认` / `reset`）。 */
  cleared: boolean;
  configStore: GroupConfigStore;
}

type SettingPatch = Omit<GroupConfigOverride, "groupId">;

type SettingParser = (input: SettingInput) => SettingPatch;

type FieldsOf<T> = {
  [K in keyof SettingPatch]-?: Required<SettingPatch>[K] extends T ? K : never;
}[keyof SettingPatch];

const toggle =
  (key: FieldsOf<boolean>): SettingParser =>
  ({ field, value }) => ({ [key]: parseToggle(field, value) });

const list =
  (key: FieldsOf<readonly string[]>, parse = parseListItems): SettingParser =>
  ({ value, cleared }) => ({ [key]: cleared ? [] : parse(value) });

const actions =
  (key: FieldsOf<PunishActions>): SettingParser =>
  ({ value }) => ({ [key]: parsePunishActions(value) });

/** 有上下限的整数；`zero` 是 0 的含义，不给就不允许 0。 */
const integer =
  (
    key: FieldsOf<number>,
    label: string,
    { min, max, zero }: { min: number; max: number; zero?: string },
  ): SettingParser =>
  ({ value }) => {
    const text = value.trim();
    const parsed = /^\d+$/u.test(text) ? Number(text) : Number.NaN;
    if ((parsed >= min && parsed <= max) || (parsed === 0 && zero !== undefined)) {
      return { [key]: parsed };
    }
    throw new Error(
      `${label}需要 ${min} 到 ${max} 的整数${zero === undefined ? "" : `，或 0（${zero}）`}`,
    );
  };

/** 文案类：清空 = 回落到上一级的文案（单群 → 全局，全局 → 内置）。 */
const message =
  (key: "warningMessage" | "welcomeMessage"): SettingParser =>
  ({ groupId, value, cleared, configStore }) => {
    if (!cleared) {
      return { [key]: value };
    }
    const fallback =
      groupId === DEFAULT_GROUP_ID
        ? configStore.builtinDefault
        : configStore.default;
    return { [key]: fallback[key] };
  };

/** 字段别名（小写）→ 解析函数。新增规则字段时在这里加一行。 */
const SETTING_PARSERS: ReadonlyMap<string, SettingParser> = new Map(
  (
    [
      [["keywords", "keyword", "关键词"], list("keywords")],
      [
        ["keywordexceptions", "exceptions", "exception", "例外词"],
        list("keywordExceptions"),
      ],
      [
        ["warning", "warningmessage", "警告", "警告文案"],
        message("warningMessage"),
      ],
      [
        ["muteduration", "mutedurationseconds", "mute", "禁言时长"],
        ({ value }) => ({ muteDurationSeconds: parseDuration(value) }),
      ],
      [["autoapprove", "autoapprovejoin", "自动通过"], toggle("autoApproveJoin")],
      [["joinaudit", "joinauditenabled", "入群审核"], toggle("joinAuditEnabled")],
      [
        ["wordfilter", "wordfilterenabled", "关键词过滤"],
        toggle("wordFilterEnabled"),
      ],
      [["export", "exportenabled", "导出"], toggle("exportEnabled")],
      [["enabled", "启用"], toggle("enabled")],
      // §B2 多选：`/rules set punish 警告,撤回,禁言`（中英文动作名都认，`none`/`清空` = 不处理）
      [
        ["punishactions", "punish", "处罚", "违规处理"],
        actions("punishActions"),
      ],
      [["flood", "floodenabled", "刷屏处理"], toggle("floodEnabled")],
      [
        ["floodmaxmessages", "刷屏条数"],
        integer("floodMaxMessages", "刷屏条数", { min: 3, max: 100 }),
      ],
      [
        ["floodwindowseconds", "刷屏时间"],
        integer("floodWindowSeconds", "刷屏时间（秒）", { min: 3, max: 120 }),
      ],
      [
        ["floodmaxrepeats", "重复次数"],
        integer("floodMaxRepeats", "重复次数", { min: 2, max: 20, zero: "不检查重复" }),
      ],
      [["floodactions", "刷屏后"], actions("floodActions")],
      [["blocklinks", "拦截链接", "拦链接"], toggle("blockLinks")],
      [["blockgroupnumbers", "拦截群号", "拦群号"], toggle("blockGroupNumbers")],
      [["blockcards", "拦卡片"], toggle("blockCards")],
      [
        ["allowedhosts", "allowlinks", "允许网址", "放行网址"],
        list("allowedHosts", (value) => parseListItems(value).map(normalizeAllowedHost)),
      ],
      [
        ["adnewcomerdays", "新人天数"],
        integer("adNewcomerDays", "新人天数", { min: 1, max: 365, zero: "所有人" }),
      ],
      [["adactions", "广告后"], actions("adActions")],
      [["escalation", "escalationenabled", "屡犯加重"], toggle("escalationEnabled")],
      [
        ["escalationdays", "屡犯天数"],
        integer("escalationDays", "统计天数", { min: 1, max: 365 }),
      ],
      [
        ["escalationsteps", "屡犯处理"],
        ({ value }) => ({ escalationSteps: parseEscalationSteps(value) }),
      ],
      [
        ["joindecision", "入群决策"],
        ({ value }) => ({ joinDecision: parseJoinDecision(value) }),
      ],
      [
        ["joinrequireclass", "requireclass", "要求班级"],
        toggle("joinRequireClass"),
      ],
      [["joinrequirename", "requirename", "要求姓名"], toggle("joinRequireName")],
      [
        ["joinrequirelisted", "requirelisted", "要求在名单中", "要求在名单里"],
        toggle("joinRequireListed"),
      ],
      [
        ["joinremindhours", "joinremind", "申请超时提醒"],
        integer("joinRemindHours", "申请超时提醒（小时）", {
          min: 1,
          max: 168,
          zero: "不提醒",
        }),
      ],
      [
        ["joinanswerpattern", "answerpattern", "入群正则"],
        ({ value, cleared }) => ({
          joinAnswerPattern: cleared
            ? ""
            : requireValidRegex(value, "入群答案正则"),
        }),
      ],
      [["joinreviewopinion", "审核意见"], toggle("joinReviewOpinion")],
      [
        ["notifyautoapproved", "autonotify", "通知自动通过", "通知自动处理"],
        toggle("notifyAutoApproved"),
      ],
      // §H5 迎新（仅群内）：`{成员}` 占位在发送时替换成 @ 该成员
      [["welcome", "welcomeenabled", "迎新"], toggle("welcomeEnabled")],
      [
        ["welcomemessage", "welcomewords", "欢迎语"],
        message("welcomeMessage"),
      ],
      [["welcomebuttons", "欢迎卡按钮"], toggle("welcomeButtons")],
      [
        ["grouprulestext", "grouprules", "群规内容"],
        ({ value, cleared }) => {
          if (value.length > GROUP_RULES_MAX_LENGTH) {
            throw new Error(`群规内容不能超过 ${GROUP_RULES_MAX_LENGTH} 个字符`);
          }
          return { groupRulesText: cleared ? "" : value };
        },
      ],
      [["allowcolleges", "允许学院", "学院白名单"], list("allowColleges")],
      [
        ["denycolleges", "禁止学院", "不允许学院", "学院黑名单"],
        list("denyColleges"),
      ],
      [["allowyears", "允许年级", "年级白名单"], list("allowYears")],
      [
        ["denyyears", "禁止年级", "不允许年级", "年级黑名单"],
        list("denyYears"),
      ],
      [
        ["rawmessageretentiondays", "messageretention", "消息保留天数"],
        ({ field, value, cleared }) => ({
          rawMessageRetentionDays: cleared
            ? 0
            : parseRetentionDays(field, value),
        }),
      ],
      [
        ["regexrules", "regex", "正则", "正则规则"],
        list("regexRules", parseRegexRules),
      ],
      // §B1 用户白名单：QQ号 / #短码 / userId
      [
        ["userwhitelist", "whitelist", "白名单", "用户白名单"],
        list("userWhitelist"),
      ],
      [
        ["schedules", "时段规则"],
        (input) => ({ schedules: input.cleared ? [] : parseSchedules(input) }),
      ],
    ] satisfies Array<[string[], SettingParser]>
  ).flatMap(([aliases, parser]) =>
    aliases.map((alias): [string, SettingParser] => [alias, parser]),
  ),
);

/** 把「字段 + 值」解析成一份局部覆盖；字段未知或值不合法时抛出中文错误。 */
export function parseRuleSetting(
  groupId: string,
  field: string,
  value: string,
  configStore: GroupConfigStore,
): GroupConfigOverride {
  const parser = SETTING_PARSERS.get(normalize(field));
  if (!parser) {
    throw new Error(`未知字段：${field}`);
  }
  const cleared = CLEAR_WORDS.has(value.toLowerCase());
  return { groupId, ...parser({ groupId, field, value, cleared, configStore }) };
}

/**
 * 时段规则：后台提交的 JSON，`[{ start, end, days, set: { 字段: 值 } }]`。
 *
 * `set` 里每一项的写法和单独设置这个字段时一样，走同一套校验。
 */
function parseSchedules({ groupId, value, configStore }: SettingInput): RuleSchedule[] {
  let items: unknown;
  try {
    items = JSON.parse(value);
  } catch {
    throw new Error("时段规则请在管理后台的「群规则 → 时段规则」中设置；这里仅可用 clear 清空");
  }
  if (!Array.isArray(items) || items.length > SCHEDULE_MAX_COUNT) {
    throw new Error(`时段最多 ${SCHEDULE_MAX_COUNT} 个`);
  }
  const schedules = items.map((item: unknown, index): RuleSchedule => {
    const { start, end, days, set } = (item ?? {}) as Record<string, unknown>;
    const name = `第 ${index + 1} 个时段`;
    if (!isClockTime(start) || !isClockTime(end)) {
      throw new Error(`${name}的时间格式应为 HH:MM，例如 23:00`);
    }
    if (
      !Array.isArray(days) ||
      !days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    ) {
      throw new Error(`${name}的星期无效`);
    }
    const entries = typeof set === "object" && set !== null ? Object.entries(set) : [];
    if (entries.length === 0) {
      throw new Error(`${name}尚未选择规则`);
    }
    const rules: ScheduledRules = {};
    for (const [field, text] of entries) {
      if (!isScheduleField(field) || typeof text !== "string") {
        throw new Error(`${name}里的「${ruleFieldLabel(field)}」不支持按时段设置`);
      }
      const { groupId: _, ...patch } = parseRuleSetting(groupId, field, text, configStore);
      Object.assign(rules, patch);
    }
    return {
      start,
      end,
      days: [...new Set(days as number[])].sort(),
      set: rules,
    };
  });
  for (const [index, schedule] of schedules.entries()) {
    const clash = schedules
      .slice(index + 1)
      .find((other) => schedulesOverlap(schedule, other));
    if (clash) {
      throw new Error(
        `「${describeScheduleTime(schedule)}」和「${describeScheduleTime(clash)}」时间重叠，同一时间仅可使用一套`,
      );
    }
  }
  return schedules;
}

/** 原始消息保留天数：`-1` = 永久保留，`0` = 不保存，其余必须是非负整数。 */
function parseRetentionDays(field: string, value: string): number {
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
  for (const [index, pattern] of patterns.entries()) {
    if (pattern.length > RULE_REGEX_MAX_LENGTH) {
      throw new Error(`单条正则不能超过 ${RULE_REGEX_MAX_LENGTH} 个字符`);
    }
    requireValidRegex(pattern, `第 ${index + 1} 条内容审核正则`);
  }
  return patterns;
}

const PUNISH_NOTHING_WORDS = ["none", "off", "无", "不处理", "清空"];

const PUNISH_ACTION_ALIASES = new Map<string, PunishActionKey>(Object.entries({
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
  移出群: "kick",
  移出: "kick",
  blacklist: "blacklist",
  black: "blacklist",
  拉黑: "blacklist",
  黑名单: "blacklist",
} as const));

/**
 * 解析违规处理动作（§B2 多选）：`警告,撤回,禁言` / `warn recall mute` / `警告、撤回` 都认。
 *
 * - `none` / `off` / `无` / `不处理` → 五个动作全关（什么都不做）；
 * - 未知动作直接报错，不静默丢弃（避免"设置成功但没生效"）。
 */
function parsePunishActions(value: string): PunishActions {
  const raw = value.trim().toLowerCase();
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
  if (PUNISH_NOTHING_WORDS.includes(raw)) {
    return actions;
  }
  const tokens = raw.split(/[\s,，、|/]+/u).filter((token) => token.length > 0);
  for (const token of tokens) {
    const key = PUNISH_ACTION_ALIASES.get(token);
    if (!key) {
      throw new Error(
        `未知的违规处理动作「${token}」；可选：${punishActionHelp()}`,
      );
    }
    actions[key] = true;
  }
  return actions;
}

/** 屡犯加重的各档：`警告,600,86400,踢出`；数字是禁言秒数。 */
function parseEscalationSteps(value: string): string[] {
  const steps = parseListItems(value).map((item) => {
    const action = PUNISH_ACTION_ALIASES.get(item.toLowerCase());
    if (action === "warn") {
      return ESCALATION_WARN;
    }
    if (action === "kick") {
      return ESCALATION_KICK;
    }
    const seconds = /^\d+$/u.test(item) ? Number(item) : 0;
    if (seconds < 60 || seconds > MAX_MUTE_DURATION_SECONDS) {
      throw new Error(
        `屡犯处理「${item}」无效；每档可填写 警告、移出群 或禁言秒数（60 到 ${MAX_MUTE_DURATION_SECONDS}）`,
      );
    }
    return String(seconds);
  });
  if (steps.length === 0 || steps.length > ESCALATION_MAX_STEPS) {
    throw new Error(`屡犯处理需要 1 到 ${ESCALATION_MAX_STEPS} 档，例如 警告,600,86400`);
  }
  return steps;
}

function punishActionHelp(): string {
  return PUNISH_ACTION_KEYS.map((key) => PUNISH_ACTION_LABELS[key]).join("/");
}

const JOIN_DECISION_ALIASES = new Map<string, JoinDecisionMode>(Object.entries({
  manual: JoinDecisionMode.Manual,
  人工: JoinDecisionMode.Manual,
  人工审核: JoinDecisionMode.Manual,
  auto: JoinDecisionMode.AutoApprove,
  auto_approve: JoinDecisionMode.AutoApprove,
  自动通过: JoinDecisionMode.AutoApprove,
  approve_on_match: JoinDecisionMode.ApproveOnMatch,
  命中通过: JoinDecisionMode.ApproveOnMatch,
  reject_on_match: JoinDecisionMode.RejectOnMatch,
  命中拒绝: JoinDecisionMode.RejectOnMatch,
  reject_on_mismatch: JoinDecisionMode.RejectOnMismatch,
  未命中拒绝: JoinDecisionMode.RejectOnMismatch,
}));

function parseJoinDecision(value: string): JoinDecisionMode {
  const parsed = JOIN_DECISION_ALIASES.get(value.trim().toLowerCase());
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
 * - 能编译但会回溯爆炸的也拒绝（见 `isRunawayRegex`）；
 * - `label` 由调用方给，避免内容审核正则报错写成「入群正则不合法」（真机踩过）；
 * - 常见写法错误翻成中文提示（`(?i)` 是 PCRE/Python 的写法，JS 不支持），
 *   后面仍附上 V8 原文，但去掉里面的 pattern：回执可能发在群里，不能明文带出内容审核正则。
 */
export function requireValidRegex(
  value: string,
  label = "入群答案正则",
): string {
  try {
    new RegExp(value, "iu");
  } catch (error) {
    const raw = formatError(error).replace(
      `/${value}/iu: `,
      () => "",
    );
    const hint = regexSyntaxHint(value, raw);
    throw new Error(
      hint.length > 0
        ? `${label}不合法：${hint}；原始报错：${raw}`
        : `${label}不合法：${raw}`,
    );
  }
  if (isRunawayRegex(value)) {
    throw new Error(
      `${label}执行过慢，可能导致机器人无响应。请移除嵌套的重复，例如将 (a+)+ 改为 a+`,
    );
  }
  return value;
}

/** 把最常见的几种正则写法错误翻成中文（命中不了就返回空串，只报 V8 原文）。 */
function regexSyntaxHint(pattern: string, rawError: string): string {
  if (/Invalid group/u.test(rawError) && /\(\?[a-zA-Z-]/u.test(pattern)) {
    return "JS 正则不支持内联标志（如 (?i)），请直接移除，匹配默认不区分大小写";
  }
  if (/Nothing to repeat/u.test(rawError)) {
    return "量词前面没有可重复的内容：如需匹配字面量 + * ?，请转义为 \\+ \\* \\?";
  }
  if (/Unterminated group|Unmatched '\)'|Lone quantifier brackets/u.test(rawError)) {
    return "括号不匹配";
  }
  if (/Invalid escape|Invalid Unicode escape/u.test(rawError)) {
    return "转义写法不合法（注意 \\p{...} 这类要配合 u 模式，本项目已默认开启）";
  }
  return "";
}
