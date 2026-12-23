/** 规则字段目录与取值的展示 / 解析（纯函数）。 */

import { durationText } from "@/lib/duration";

/** 控件形态；`list` 逗号分隔，`lines` 一行一条。 */
export type RuleControl =
  | "toggle"
  | "choice"
  | "actions"
  | "number"
  | "duration"
  | "text"
  | "textarea"
  | "list"
  | "lines"
  | "steps";

export interface RuleFieldDef {
  /** 规范字段名：提交给后端的就是它。 */
  field: string;
  label: string;
  hint?: string;
  control: RuleControl;
  options?: ReadonlyArray<{ value: string; label: string }>;
  /** 数字后面的单位。 */
  unit?: string;
}

export interface RuleSection {
  title: string;
  hint: string;
  fields: readonly RuleFieldDef[];
}

const DECISIONS = [
  { value: "manual", label: "全部人工审批" },
  { value: "auto_approve", label: "全部自动通过" },
  { value: "approve_on_match", label: "符合要求就通过，其余人工" },
  { value: "reject_on_match", label: "符合要求就拒绝，其余人工" },
  { value: "reject_on_mismatch", label: "不符合要求就拒绝，其余人工" },
] as const;

/** 违规处理动作：与机器人规则面板同一顺序、同一叫法。 */
const PUNISH_ACTIONS = [
  { value: "warn", label: "警告" },
  { value: "recall", label: "撤回" },
  { value: "mute", label: "禁言" },
  { value: "kick", label: "踢出" },
  { value: "blacklist", label: "拉黑" },
] as const;

/**
 * 页面上的分组与顺序。
 *
 * 这里只管「怎么摆、用什么控件」：值合不合法一律由机器人侧的 `parseRuleSetting` 判。
 * 后端多出来、这里没列的字段会进「其他字段」只读展示，不会悄悄漏掉。
 * 关键词单独一块（逐条增删，见 `RuleKeywords.vue`）。
 */
export const RULE_SECTIONS: readonly RuleSection[] = [
  {
    title: "入群审批",
    hint: "收到入群申请后怎么处理。",
    fields: [
      { field: "joinAuditEnabled", label: "入群审核", hint: "关掉后不自动处理，申请全部留给人工。", control: "toggle" },
      { field: "joinDecision", label: "处理方式", hint: "「要求」是下面勾的那几项。", control: "choice", options: DECISIONS },
      { field: "autoApproveJoin", label: "自动通过（旧开关）", hint: "开着就等于全部自动通过，会盖过上面的「全部人工审批」。", control: "toggle" },
      { field: "joinRequireClass", label: "回答里要有班级", control: "toggle" },
      { field: "joinRequireName", label: "回答里要有姓名", control: "toggle" },
      { field: "joinRequireListed", label: "要在本群名单里", hint: "名单在这一组最下面导入。对不上的转人工，不会自动拒绝；没有名单时全部转人工。", control: "toggle" },
      { field: "joinAnswerPattern", label: "回答要符合的格式", hint: "写正则表达式；留空表示不检查。", control: "text" },
      { field: "joinReviewOpinion", label: "给出审核意见", hint: "需要人工时，附上机器人的判断供参考。", control: "toggle" },
      { field: "notifyAutoApproved", label: "自动处理的也通知", hint: "默认只在需要人工时通知审核员。", control: "toggle" },
      { field: "joinRemindHours", label: "多久没处理就提醒", hint: "私信提醒订阅了入群申请的人，每条申请只提醒一次，夜里 11 点到早上 8 点不发。填 0 表示不提醒。", control: "number", unit: "小时" },
    ],
  },
  {
    title: "学院与年级",
    hint: "按班级库限制谁能进群，用逗号或顿号分隔。禁止名单优先；允许名单留空表示不限。",
    fields: [
      { field: "allowColleges", label: "允许的学院", control: "list" },
      { field: "denyColleges", label: "禁止的学院", control: "list" },
      { field: "allowYears", label: "允许的年级", hint: "两位数字，例如 23、24。", control: "list" },
      { field: "denyYears", label: "禁止的年级", control: "list" },
    ],
  },
  {
    title: "消息审核",
    hint: "群消息命中关键词或正则后怎么处理。禁言时长、警告文案和「不审核的成员」对下面的刷屏、广告也有效。",
    fields: [
      { field: "wordFilterEnabled", label: "检查关键词和正则", control: "toggle" },
      { field: "punishActions", label: "命中后", hint: "可以多选；一个都不选就是不处理。", control: "actions", options: PUNISH_ACTIONS },
      { field: "muteDurationSeconds", label: "禁言时长", control: "duration" },
      { field: "warningMessage", label: "警告文案", hint: "清空会改用上一级的文案。", control: "textarea" },
      { field: "keywordExceptions", label: "例外词", hint: "关键词出现在这些词里时不算，例如关键词是「操」，这里填「体操、操场」。", control: "list" },
      { field: "regexRules", label: "正则规则", hint: "一行一条，不区分大小写。", control: "lines" },
      { field: "userWhitelist", label: "不审核的成员", hint: "QQ号或 #短码，用逗号分隔。", control: "list" },
    ],
  },
  {
    title: "刷屏",
    hint: "短时间内连着发，或反复发同一句话。需要机器人能收到所有群消息；审核员、群主和 QQ 群管理员不受影响。",
    fields: [
      { field: "floodEnabled", label: "处理刷屏", control: "toggle" },
      { field: "floodMaxMessages", label: "发满多少条算刷屏", hint: "一次发 9 张图算 9 条，建议不低于 10。", control: "number", unit: "条" },
      { field: "floodWindowSeconds", label: "在多长时间内", control: "number", unit: "秒" },
      { field: "floodMaxRepeats", label: "同一句话重复多少次", hint: "按 1 分钟内算；填 0 表示不看重复。", control: "number", unit: "次" },
      { field: "floodActions", label: "刷屏后", hint: "撤回会连同这一波前面的消息一起撤。", control: "actions", options: PUNISH_ACTIONS },
    ],
  },
  {
    title: "广告",
    hint: "只看文字、链接和分享卡片，认不出图片里的广告。拿不准的不处理，只在审计里记一条「转人工审核」。",
    fields: [
      { field: "blockLinks", label: "拦外部链接", hint: "除了放行的网址，其他链接都算。", control: "toggle" },
      { field: "blockGroupNumbers", label: "拦群号", hint: "包括加群链接；机器人管的群的群号不算。", control: "toggle" },
      { field: "blockCards", label: "拦分享卡片", hint: "小程序、名片、图文和视频分享。", control: "toggle" },
      { field: "allowedHosts", label: "放行的网址", hint: "用逗号分隔，例如 docs.qq.com；子域名一起放行。", control: "list" },
      { field: "adNewcomerDays", label: "只查进群不满", hint: "填 0 表示查所有人。查不到进群时间的（多半进群较早）按老成员算，不查。", control: "number", unit: "天" },
      { field: "adActions", label: "发广告后", control: "actions", options: PUNISH_ACTIONS },
    ],
  },
  {
    title: "屡犯加重",
    hint: "对关键词、刷屏、广告都有效。开启后，撤回仍按各自的设置，警告、禁言、移出群改由第几次违规决定，也不会自动拉黑。已解除或申诉通过的不算，一分钟内连续违规算一次。",
    fields: [
      { field: "escalationEnabled", label: "按次数加重", control: "toggle" },
      { field: "escalationDays", label: "统计最近", control: "number", unit: "天" },
      { field: "escalationSteps", label: "每次怎么处理", hint: "超过最后一档后，一直按最后一档。", control: "steps" },
    ],
  },
  {
    title: "迎新",
    hint: "新成员进群时在群里发一条欢迎。",
    fields: [
      { field: "welcomeEnabled", label: "发送欢迎", control: "toggle" },
      { field: "welcomeMessage", label: "欢迎语", hint: "{成员} 会换成 @ 新成员；清空会改用上一级的文案。", control: "textarea" },
      { field: "welcomeButtons", label: "欢迎卡带按钮", hint: "「看群规」「填资料」「看活动」，点了以后私信回给本人。QQ 没给机器人开自定义按钮时，只发文字。", control: "toggle" },
      { field: "groupRulesText", label: "群规内容", hint: "点「看群规」时发的内容，最多 1500 字；留空就不放这个按钮。", control: "textarea" },
    ],
  },
  {
    title: "其他",
    hint: "",
    fields: [
      { field: "enabled", label: "在这个群启用机器人", control: "toggle" },
      { field: "exportEnabled", label: "允许导出", control: "toggle" },
      { field: "rawMessageRetentionDays", label: "违规消息原文保留", hint: "0 = 不保存，-1 = 一直保留。", control: "number", unit: "天" },
    ],
  },
];

const AD_SWITCHES = ["blockLinks", "blockGroupNumbers", "blockCards"] as const;

/** 开关没开时，下面的细项先不显示。 */
const SHOWN_WITH: Readonly<Record<string, readonly string[]>> = {
  floodMaxMessages: ["floodEnabled"],
  floodWindowSeconds: ["floodEnabled"],
  floodMaxRepeats: ["floodEnabled"],
  floodActions: ["floodEnabled"],
  allowedHosts: AD_SWITCHES,
  adNewcomerDays: AD_SWITCHES,
  adActions: AD_SWITCHES,
  escalationDays: ["escalationEnabled"],
  escalationSteps: ["escalationEnabled"],
  welcomeButtons: ["welcomeEnabled"],
  groupRulesText: ["welcomeButtons"],
};

/**
 * 旧开关只在「全部人工审批」时有用：选了别的处理方式就不显示，免得以为它还管事。
 */
export function isRuleVisible(field: string, textOf: (field: string) => string): boolean {
  const parents = SHOWN_WITH[field];
  if (parents) {
    return parents.some((parent) => textOf(parent) === "on");
  }
  return field !== "autoApproveJoin" || textOf("joinDecision") === "manual" || textOf("joinDecision") === "";
}

/**
 * 把入群审批那几个互相影响的选项合成一句话：现在来一条申请会怎样。
 *
 * 口径跟机器人的 `effectiveMode` 与 `JoinRuleEvaluator` 走；读不到生效值时返回空串。
 */
export function describeJoinPolicy(textOf: (field: string) => string): string {
  const decision = textOf("joinDecision");
  if (decision === "") {
    return "";
  }
  if (textOf("enabled") === "off") {
    return "这个群没有启用机器人，申请都要人工审批。";
  }
  if (textOf("joinAuditEnabled") === "off") {
    return "入群审核关着，申请都要人工审批。";
  }
  if (decision === "auto_approve" || (decision === "manual" && textOf("autoApproveJoin") === "on")) {
    if (textOf("joinRequireListed") === "on") {
      const denied = hasLists(textOf) ? "学院或年级不在允许范围内的自动拒绝，" : "";
      return `和本群名单对得上的自动通过；${denied}其余转人工。`;
    }
    return hasLists(textOf)
      ? "申请会自动通过；学院或年级不在允许范围内的自动拒绝。"
      : "所有申请都会自动通过。";
  }
  if (decision === "manual") {
    return "所有申请都等人工审批。";
  }
  const needs = [
    textOf("joinRequireClass") === "on" ? "写了班级" : "",
    textOf("joinRequireName") === "on" ? "写了姓名" : "",
    textOf("joinAnswerPattern").trim() !== "" ? "符合指定格式" : "",
    hasLists(textOf) ? "学院和年级在允许范围内" : "",
  ].filter((need) => need !== "");
  const listed = textOf("joinRequireListed") === "on";
  if (needs.length === 0 && listed && decision === "reject_on_mismatch") {
    return "名单对不上也不会自动拒绝，所以申请都会转人工。";
  }
  if (needs.length === 0 && !listed) {
    return "还没有设任何要求，所以申请都会转人工。请在下面至少勾一项。";
  }
  const matched = [
    needs.length > 0 ? `回答里${needs.join("、")}` : "",
    listed ? "和本群名单对得上" : "",
  ]
    .filter((part) => part !== "")
    .join("，并且");
  const rest = hasLists(textOf) ? "；学院或年级不符的自动拒绝，其余转人工。" : "；其余转人工。";
  switch (decision) {
    case "approve_on_match":
      return `${matched}，就自动通过${rest}`;
    case "reject_on_match":
      return `${matched}，就自动拒绝${rest}`;
    case "reject_on_mismatch":
      return `没做到「${needs.join("、")}」就自动拒绝；做到了的，以及拿不准的转人工。`;
    default:
      return "";
  }
}

function hasLists(textOf: (field: string) => string): boolean {
  return ["allowColleges", "denyColleges", "allowYears", "denyYears"].some(
    (field) => textOf(field).trim() !== "",
  );
}

const FIELDS = new Map(
  RULE_SECTIONS.flatMap((section) => section.fields).map((def) => [def.field, def]),
);

/** 按字段名取目录；页面没有控件的字段返回 `undefined`。 */
export function ruleField(field: string): RuleFieldDef | undefined {
  return FIELDS.get(field);
}

/** 不在表单里、各有各的界面的字段。 */
const LABELS_ELSEWHERE: Readonly<Record<string, string>> = {
  keywords: "关键词",
  schedules: "时段规则",
};

export function ruleLabel(field: string): string {
  return LABELS_ELSEWHERE[field] ?? FIELDS.get(field)?.label ?? field;
}

/** 页面没有对应控件的字段（后端新加的）：只读列出来。 */
export function isKnownRule(field: string): boolean {
  return field === "groupId" || field in LABELS_ELSEWHERE || FIELDS.has(field);
}

/** 字段值 → 控件里的文本；各控件都用字符串存草稿，比较「改没改」才简单。 */
export function ruleValueToText(def: RuleFieldDef, value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }
  if (def.control === "toggle") {
    return value === true ? "on" : "off";
  }
  if (def.control === "actions") {
    const actions = value as Record<string, unknown>;
    return (def.options ?? [])
      .map((option) => option.value)
      .filter((key) => actions[key] === true)
      .join(",");
  }
  return Array.isArray(value)
    ? value.join(def.control === "lines" ? "\n" : def.control === "steps" ? "," : "，")
    : String(value);
}

/** 控件文本 → 提交值：空的写成机器人认的「清空」（动作一个都没选是 `none`）。 */
export function ruleTextToValue(def: RuleFieldDef, text: string): string {
  const trimmed = text.trim();
  if (trimmed !== "") {
    return trimmed;
  }
  return def.control === "actions" ? "none" : "clear";
}

/** 控件文本 → 确认框里给人看的写法。 */
export function describeRuleText(def: RuleFieldDef, text: string): string {
  const trimmed = text.trim();
  switch (def.control) {
    case "toggle":
      return trimmed === "" ? "未知" : trimmed === "on" ? "开" : "关";
    case "choice":
      return def.options?.find((option) => option.value === trimmed)?.label ?? trimmed;
    case "actions":
      return trimmed === ""
        ? "不处理"
        : trimmed
            .split(",")
            .map((key) => def.options?.find((option) => option.value === key)?.label ?? key)
            .join(" + ");
    case "steps":
      return trimmed
        .split(",")
        .map((step, at) => `第 ${at + 1} 次${stepText(step)}`)
        .join("，");
    case "duration":
      return /^\d+$/.test(trimmed) ? durationText(Number(trimmed)) : trimmed || "（空）";
    case "number":
      return trimmed === "" ? "（空）" : `${trimmed} ${def.unit ?? ""}`.trim();
    default:
      return trimmed === "" ? "（空）" : trimmed;
  }
}

function stepText(step: string): string {
  if (step === "warn") {
    return "只警告";
  }
  return step === "kick" ? "移出群" : `禁言 ${durationText(Number(step))}`;
}

/** 没有对应控件的字段怎么显示：开关说开 / 关，列表用顿号连，空值说「（空）」。 */
export function displayRuleValue(value: unknown): string {
  if (typeof value === "boolean") {
    return value ? "开" : "关";
  }
  const text = Array.isArray(value)
    ? value.join("、")
    : typeof value === "object" && value !== null
      ? JSON.stringify(value)
      : String(value);
  return text === "" ? "（空）" : text;
}

/**
 * 一次粘贴多个词：**逗号 / 顿号 / 空格**（含全角与换行）都当分隔符，拆成数组交给后端。
 *
 * 为什么在前端拆：后端的 `words` 就是「批量逐条」的语义，一次请求比循环单发少很多往返；
 * 逐条的校验（空 / 超长 / 已存在 / 不存在）仍然由后端做，错的只进 `skipped`。
 */
export function splitWords(text: string): string[] {
  return text
    .split(/[,，、;；\s]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

/** 把后端的 `skipped` 展开成人话：`词（原因）` 逐个列出，不静默吞掉。 */
export function skipText(skipped: Array<{ word: string; reason: string }>): string {
  return skipped.map((item) => `${item.word === "" ? "（空）" : item.word}（${item.reason}）`).join("；");
}
