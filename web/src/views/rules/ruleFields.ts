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
  { value: "approve_on_match", label: "符合要求时通过，其余转人工" },
  { value: "reject_on_match", label: "符合要求时拒绝，其余转人工" },
  { value: "reject_on_mismatch", label: "不符合要求时拒绝，其余转人工" },
] as const;

/** 违规处理动作：与机器人规则面板同一顺序、同一叫法。 */
const PUNISH_ACTIONS = [
  { value: "warn", label: "警告" },
  { value: "recall", label: "撤回" },
  { value: "mute", label: "禁言" },
  { value: "kick", label: "移出群" },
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
    hint: "收到入群申请后的处理方式。",
    fields: [
      { field: "joinAuditEnabled", label: "入群审核", hint: "关闭后不自动处理，申请全部转人工审批。", control: "toggle" },
      { field: "joinDecision", label: "处理方式", hint: "「要求」指下方勾选的各项。", control: "choice", options: DECISIONS },
      { field: "autoApproveJoin", label: "自动通过（旧开关）", hint: "开启后等同于全部自动通过，优先于上方的「全部人工审批」。", control: "toggle" },
      { field: "joinRequireClass", label: "要求回答包含班级", control: "toggle" },
      { field: "joinRequireName", label: "要求回答包含姓名", control: "toggle" },
      { field: "joinRequireListed", label: "要求在本群名单中", hint: "名单在本组底部导入。不一致的转人工审批，不会自动拒绝；无名单时全部转人工审批。", control: "toggle" },
      { field: "joinAnswerPattern", label: "回答格式要求", hint: "填写正则表达式；留空表示不检查。", control: "text" },
      { field: "joinReviewOpinion", label: "提供审核意见", hint: "需要人工时，附上机器人的判断供参考。", control: "toggle" },
      { field: "notifyAutoApproved", label: "通知自动处理结果", hint: "默认仅在需要人工时通知审核员。", control: "toggle" },
      { field: "joinRemindHours", label: "超时未处理提醒", hint: "私信提醒已订阅入群申请的成员，每条申请仅提醒一次，23:00 至次日 8:00 不发送。填 0 表示不提醒。", control: "number", unit: "小时" },
    ],
  },
  {
    title: "学院与年级",
    hint: "按班级库限制入群范围，用逗号或顿号分隔。禁止名单优先；允许名单留空表示不限。",
    fields: [
      { field: "allowColleges", label: "允许的学院", control: "list" },
      { field: "denyColleges", label: "禁止的学院", control: "list" },
      { field: "allowYears", label: "允许的年级", hint: "两位数字，例如 23、24。", control: "list" },
      { field: "denyYears", label: "禁止的年级", control: "list" },
    ],
  },
  {
    title: "消息审核",
    hint: "群消息命中关键词或正则后的处理方式。禁言时长、警告文案和「不审核的成员」对下面的刷屏、广告也有效。",
    fields: [
      { field: "wordFilterEnabled", label: "检查关键词和正则", control: "toggle" },
      { field: "punishActions", label: "命中后", hint: "可以多选；不选择表示不处理。", control: "actions", options: PUNISH_ACTIONS },
      { field: "muteDurationSeconds", label: "禁言时长", control: "duration" },
      { field: "warningMessage", label: "警告文案", hint: "清空后使用上一级的文案。", control: "textarea" },
      { field: "keywordExceptions", label: "例外词", hint: "关键词出现在这些词中时不视为命中。例如关键词为「操」时，可填写「体操、操场」。", control: "list" },
      { field: "regexRules", label: "正则规则", hint: "一行一条，不区分大小写。", control: "lines" },
      { field: "userWhitelist", label: "不审核的成员", hint: "QQ号或 #短码，用逗号分隔。", control: "list" },
    ],
  },
  {
    title: "刷屏",
    hint: "短时间内连续发送消息，或重复发送相同内容。需要机器人可接收所有群消息；审核员、群主和 QQ 群管理员不受影响。",
    fields: [
      { field: "floodEnabled", label: "处理刷屏", control: "toggle" },
      { field: "floodMaxMessages", label: "刷屏消息数", hint: "一次发送 9 张图片计为 9 条，建议不低于 10。", control: "number", unit: "条" },
      { field: "floodWindowSeconds", label: "在统计时长", control: "number", unit: "秒" },
      { field: "floodMaxRepeats", label: "相同内容重复次数", hint: "按 1 分钟内计算；填 0 表示不检查重复。", control: "number", unit: "次" },
      { field: "floodActions", label: "刷屏后", hint: "撤回时会一并撤回本轮此前的消息。", control: "actions", options: PUNISH_ACTIONS },
    ],
  },
  {
    title: "广告",
    hint: "仅检查文字、链接和分享卡片，无法识别图片中的广告。无法确定的不处理，仅在审计中记录「转人工审核」。",
    fields: [
      { field: "blockLinks", label: "拦截外部链接", hint: "除允许的网址外，其他链接均视为外部链接。", control: "toggle" },
      { field: "blockGroupNumbers", label: "拦截群号", hint: "包括加群链接；机器人管理的群除外。", control: "toggle" },
      { field: "blockCards", label: "拦截分享卡片", hint: "小程序、名片、图文和视频分享。", control: "toggle" },
      { field: "allowedHosts", label: "允许的网址", hint: "用逗号分隔，例如 docs.qq.com；子域名同样允许。", control: "list" },
      { field: "adNewcomerDays", label: "仅检查入群不满", hint: "填 0 表示检查所有成员。无法获取入群时间的成员视为老成员，不检查。", control: "number", unit: "天" },
      { field: "adActions", label: "发广告后", control: "actions", options: PUNISH_ACTIONS },
    ],
  },
  {
    title: "屡犯加重",
    hint: "对关键词、刷屏和广告均有效。开启后，撤回仍按各自的设置执行，警告、禁言和移出群由违规次数决定，且不会自动拉黑。已解除或申诉通过的不计入，一分钟内的连续违规计为一次。",
    fields: [
      { field: "escalationEnabled", label: "按次数加重", control: "toggle" },
      { field: "escalationDays", label: "统计范围", control: "number", unit: "天" },
      { field: "escalationSteps", label: "各次处理方式", hint: "超过最后一档后，按最后一档处理。", control: "steps" },
    ],
  },
  {
    title: "迎新",
    hint: "新成员入群时在群内发送欢迎消息。",
    fields: [
      { field: "welcomeEnabled", label: "发送欢迎", control: "toggle" },
      { field: "welcomeMessage", label: "欢迎语", hint: "{成员} 会替换为 @ 新成员；清空后使用上一级的文案。", control: "textarea" },
      { field: "welcomeButtons", label: "欢迎卡片带按钮", hint: "包含「查看群规」「填写资料」「查看活动」，点击后私信回复本人。机器人未获得 QQ 自定义按钮权限时，仅发送文字。", control: "toggle" },
      { field: "groupRulesText", label: "群规内容", hint: "点击「查看群规」时发送的内容，最多 1500 字；留空则不显示该按钮。", control: "textarea" },
    ],
  },
  {
    title: "其他",
    hint: "",
    fields: [
      { field: "enabled", label: "在该群启用机器人", control: "toggle" },
      { field: "exportEnabled", label: "允许导出", control: "toggle" },
      { field: "rawMessageRetentionDays", label: "违规消息原文保留", hint: "0 = 不保存，-1 = 永久保留。", control: "number", unit: "天" },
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
    return "该群未启用机器人，所有申请均需人工审批。";
  }
  if (textOf("joinAuditEnabled") === "off") {
    return "入群审核已关闭，所有申请均需人工审批。";
  }
  if (decision === "auto_approve" || (decision === "manual" && textOf("autoApproveJoin") === "on")) {
    if (textOf("joinRequireListed") === "on") {
      const denied = hasLists(textOf) ? "学院或年级不在允许范围内的自动拒绝，" : "";
      return `与本群名单一致的自动通过；${denied}其余转人工。`;
    }
    return hasLists(textOf)
      ? "申请会自动通过；学院或年级不在允许范围内的自动拒绝。"
      : "所有申请都会自动通过。";
  }
  if (decision === "manual") {
    return "所有申请均需人工审批。";
  }
  const needs = [
    textOf("joinRequireClass") === "on" ? "包含班级" : "",
    textOf("joinRequireName") === "on" ? "包含姓名" : "",
    textOf("joinAnswerPattern").trim() !== "" ? "符合指定格式" : "",
    hasLists(textOf) ? "学院和年级在允许范围内" : "",
  ].filter((need) => need !== "");
  const listed = textOf("joinRequireListed") === "on";
  if (needs.length === 0 && listed && decision === "reject_on_mismatch") {
    return "名单不一致时不会自动拒绝，因此所有申请均转人工审批。";
  }
  if (needs.length === 0 && !listed) {
    return "尚未设置任何要求，所有申请均转人工审批。请在下方至少勾选一项。";
  }
  const matched = [
    needs.length > 0 ? `回答${needs.join("、")}` : "",
    listed ? "与本群名单一致" : "",
  ]
    .filter((part) => part !== "")
    .join("，并且");
  const rest = hasLists(textOf) ? "；学院或年级不符的自动拒绝，其余转人工。" : "；其余转人工。";
  switch (decision) {
    case "approve_on_match":
      return `${matched}，则自动通过${rest}`;
    case "reject_on_match":
      return `${matched}，则自动拒绝${rest}`;
    case "reject_on_mismatch":
      return `未满足「${needs.join("、")}」时自动拒绝；已满足或无法确定的转人工审批。`;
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
    return "仅警告";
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
