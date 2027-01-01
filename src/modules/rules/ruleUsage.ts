import type { EffectiveGroupConfig } from "./groupConfigCore.js";
import { describeEscalationSteps, describePunishActions } from "./groupConfigCore.js";
import { formatDuration } from "../../kernel/duration.js";
import { RULE_KEYWORD_MAX_LENGTH, RULE_PANEL_FIELDS, ruleValueLabel } from "./ruleFields.js";

/** `/rules` 的用法说明、拒绝文案与「当前生效配置」的纯文本渲染。 */

const RULE_FIELDS_HELP = [
  "  keywords 广告,刷屏 / keywords clear",
  "  exceptions 体操,操场 / exceptions clear   例外词：关键词出现在这些词中时不视为命中",
  "  warning <文案> / warning clear",
  "  muteDuration <秒>",
  "  wordFilter on|off",
  "  joinAudit on|off",
  "  autoApprove on|off",
  "  export on|off",
  "  enabled on|off",
  "  punish 警告,撤回,禁言                  违规处理（**多选**；none = 全关；不自动移出群）",
  "  flood on|off                          刷屏处理（同时可设 floodMaxMessages / floodWindowSeconds / floodMaxRepeats / floodActions）",
  "  blockLinks / blockGroupNumbers / blockCards on|off   拦截外部链接 / 群号 / 分享卡片",
  "  allowedHosts <网址列表> / clear        允许的网址（子域名同样允许）",
  "  adNewcomerDays <天数>                 仅检查入群不满指定天数的成员（0 = 所有成员）",
  "  adActions 警告,撤回                    发布广告后的处理方式",
  "  escalation on|off                     屡犯加重",
  "  escalationDays <天数>                 统计天数",
  "  escalationSteps 警告,600,86400        第 1、2、3 次的处理方式（数字 = 禁言秒数，可填 移出群）",
  "  joinDecision manual|auto_approve|approve_on_match|reject_on_match|reject_on_mismatch",
  "  joinRequireClass on|off               入群答案必须包含班级库中的班级",
  "  joinRequireName on|off                入群答案必须包含姓名",
  "  joinRequireListed on|off              须与后台导入的本群名单一致（不一致转人工审批）",
  "  joinRemindHours <小时>                申请超时未处理时私信提醒审核员（0 = 不提醒）",
  "  joinAnswerPattern <正则> / clear      入群答案必须匹配的额外正则",
  "  joinReviewOpinion on|off              人工审核时是否提供审核意见",
  "  notifyAutoApproved on|off             机器人自动通过/拒绝的申请是否也推送给审核员",
  "  welcome on|off                        新成员加入时是否在群内 @ 该成员并发送欢迎卡片",
  "  welcomeMessage <文案>                 欢迎语；用 {成员} 代表 @ 该成员（清空 = 恢复默认）",
  "  welcomeButtons on|off                 欢迎卡片带「查看群规 / 填写资料 / 查看活动」按钮",
  "  groupRulesText <文案> / clear         「查看群规」发给成员的内容",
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

/** `/rules add` 的用法（关键词 / 例外词 / 正则 / 白名单逐条增删，§C）。 */
export const RULES_ADD_USAGE = [
  "用法：/rules add keyword <词>",
  "      /rules add exception <词>        例外词（关键词出现在该词中时不视为命中）",
  "      /rules add regex <正则>          消息正则（命中后的处理与关键词相同）",
  "      /rules add whitelist <QQ号|#短码|userId>   用户白名单（豁免关键词 / 正则判断）",
  "私信：/rules add <群号|#群短码> <keyword|exception|regex|whitelist> <值>",
  "全局：/rules add all <字段> <值>（仅全局超管）",
  `关键词会去除首尾空格、去重并按字典序保存，单条不超过 ${RULE_KEYWORD_MAX_LENGTH} 字；`,
  "正则会校验合法性、单条不超过 200 字；白名单按用户解析成内部 id。",
].join("\n");

export const RULES_DEL_USAGE = [
  "用法：/rules del keyword <词|#序号>     序号见关键词子卡",
  "      /rules del exception <词>",
  "      /rules del regex <序号|正则>     删除一条正则（序号见规则子卡）",
  "      /rules del whitelist <QQ号|#短码|userId>   移出用户白名单",
  "私信：/rules del <群号|#群短码> <keyword|exception|regex|whitelist> <值>",
  "全局：/rules del all <字段> <值>（仅全局超管）",
].join("\n");

export const RULES_PANEL_USAGE = [
  "用法：/rules panel <子卡> [+页码]      打开一张设置子卡",
  "      /rules reset <子卡>             该页恢复继承",
  "      /rules reset 全部               本群全部规则恢复继承",
  `子卡：${Object.keys(RULE_PANEL_FIELDS).join("、")}`,
  "私信中在子卡前写群号或 #群短码；全局规则写 all。",
].join("\n");

export const GLOBAL_RULES_SET_USAGE = [
  "用法：/rules set all <字段> <值>（仅全局超管）",
  "字段：",
  ...RULE_FIELDS_HELP,
].join("\n");

export const GLOBAL_RULES_DENIED =
  "权限不足：全局规则仅全局超管可查看与修改。";

/**
 * 关键词只显示条数：群里明文列出违规词会被平台判「消息内容违规」，词表只走私信。
 */
export const keywordSummary = (keywords: readonly string[]): string =>
  keywords.length > 0
    ? `共 ${keywords.length} 条（在「关键词」中点击「词表」私信查看）`
    : "（未配置）";

const joinOr = (items: readonly string[], empty: string): string =>
  items.length > 0 ? items.join("、") : empty;

function describeAdTargets(config: EffectiveGroupConfig): string {
  const targets = [
    config.blockLinks ? "外部链接" : "",
    config.blockGroupNumbers ? "群号" : "",
    config.blockCards ? "分享卡片" : "",
  ].filter((target) => target !== "");
  return targets.length > 0
    ? `${targets.join("、")} → ${describePunishActions(config.adActions)}`
    : "关";
}

const onOff = (value: boolean): string => (value ? "开" : "关");

export function formatEffectiveConfig(
  config: EffectiveGroupConfig,
  header: string,
): string {
  const pattern = config.joinAnswerPattern
    ? ` · 正则 /${config.joinAnswerPattern}/`
    : "";
  return [
    header,
    `启用：${onOff(config.enabled)}`,
    `关键词过滤：${onOff(config.wordFilterEnabled)}`,
    `关键词：${keywordSummary(config.keywords)}`,
    `例外词：${config.keywordExceptions.length > 0 ? `共 ${config.keywordExceptions.length} 条` : "（未配置）"}`,
    `违规处理：${describePunishActions(config.punishActions)}`,
    `刷屏处理：${config.floodEnabled ? `${config.floodWindowSeconds} 秒 ${config.floodMaxMessages} 条 → ${describePunishActions(config.floodActions)}` : "关"}`,
    `拦截广告：${describeAdTargets(config)}`,
    `屡犯加重：${config.escalationEnabled ? `${config.escalationDays} 天内 ${describeEscalationSteps(config.escalationSteps)}` : "关"}`,
    `入群审核：${onOff(config.joinAuditEnabled)}`,
    `入群决策：${ruleValueLabel("joinDecision", config.joinDecision)}`,
    `入群要求：班级 ${onOff(config.joinRequireClass)} · 姓名 ${onOff(config.joinRequireName)} · 在名单中 ${onOff(config.joinRequireListed)}${pattern}`,
    `申请超时提醒：${config.joinRemindHours > 0 ? `${config.joinRemindHours} 小时未处理` : "关"}`,
    `审核意见：${onOff(config.joinReviewOpinion)}`,
    `自动通过：${onOff(config.autoApproveJoin)}`,
    `自动处理也通知：${onOff(config.notifyAutoApproved)}`,
    `导出功能：${onOff(config.exportEnabled)}`,
    `警告文案：${config.warningMessage}`,
    `禁言时长：${formatDuration(config.muteDurationSeconds)}`,
    `允许学院：${joinOr(config.allowColleges, "（不限）")}`,
    `禁止学院：${joinOr(config.denyColleges, "（无）")}`,
    `允许年级：${joinOr(config.allowYears, "（不限）")}`,
    `禁止年级：${joinOr(config.denyYears, "（无）")}`,
  ].join("\n");
}
