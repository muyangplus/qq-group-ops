import {
  actionButton,
  type CardResult,
  viewButton,
} from "../../bot/commandKit.js";
import { formatDuration } from "../../kernel/duration.js";
import type { RulesContext } from "./context.js";
import {
  describeEscalationSteps,
  describePunishActions,
  PUNISH_ACTION_LABELS,
  type PunishActionKey,
} from "./groupConfigCore.js";
import { denyUnlessManager } from "./ruleAccess.js";
import {
  ruleBackButton,
  type RuleButtonField,
  ruleChoiceButton,
  rulePanelButton,
  ruleRestoreButton,
  ruleToggleButton,
} from "./ruleButtons.js";
import {
  normalizeRulePanel,
  type RosterMode,
  type RulePanelId,
} from "./ruleFields.js";
import { keywordPanel, regexPanel, rosterPanel } from "./ruleListPanels.js";
import {
  overrideLabel,
  ruleInheritanceLine,
  rulePanelCard,
  type RulePanelRequest,
} from "./rulePanelKit.js";

/**
 * 群规则子卡（§C）：开关 / 入群审核 / 违规处理 / 迎新 / 更多，以及列表类子卡的分发。
 *
 * 按钮语义统一为**显示当前状态**（`关键词过滤 开`）；开关是回调，点击即切换并回到同一子卡；
 * 每张子卡底部是「恢复本页继承」（二次确认，清本页字段的覆盖）与返回。
 */

type PanelRenderer = (
  ctx: RulesContext,
  request: RulePanelRequest,
) => CardResult;

const PANELS: Record<RulePanelId, PanelRenderer> = {
  toggle: togglePanel,
  decision: decisionPanel,
  punish: punishPanel,
  keyword: keywordPanel,
  regex: regexPanel,
  roster: rosterPanel,
  welcome: welcomePanel,
  guard: guardPanel,
  more: morePanel,
};

/** 打开一张子卡（按 id 分发，群管理员起）。 */
export function rulesPanelCard(
  ctx: RulesContext,
  panel: string,
  targetGroupId: string,
  userId: string,
  notice?: string,
  page = 1,
  mode: RosterMode = "allow",
): CardResult {
  return (
    denyUnlessManager(ctx, userId, targetGroupId, "修改规则") ??
    PANELS[normalizeRulePanel(panel)](ctx, {
      groupId: targetGroupId,
      notice,
      page,
      mode,
    })
  );
}

/** 子卡：开关设置（一行 2 个，正文逐条列出「字段：当前值（来源）」）。 */
function togglePanel(ctx: RulesContext, request: RulePanelRequest): CardResult {
  const { groupId } = request;
  const config = ctx.configStore.get(groupId);
  const switches = [
    { field: "wordFilterEnabled", label: "过滤" },
    { field: "joinAuditEnabled", label: "入群审核" },
    { field: "exportEnabled", label: "导出" },
  ] as const;
  const [wordFilter, joinAudit, exporting] = switches.map(({ field, label }) =>
    ruleToggleButton(groupId, {
      id: field,
      label,
      field,
      panel: "toggle",
      enabled: config[field],
    }),
  );
  return rulePanelCard(
    ctx,
    request,
    "群规则 · 开关设置",
    switches.map(
      ({ field, label }) =>
        `${label}：${config[field] ? "开" : "关"}（${overrideLabel(ctx, groupId, field)}）`,
    ),
    [
      [wordFilter!, joinAudit!],
      [exporting!],
      [ruleRestoreButton(groupId, "toggle"), ruleBackButton(groupId)],
    ],
  );
}

/** 子卡：入群审核（5 个决策枚举 + 要求班级/姓名，`●` 标当前值）。 */
function decisionPanel(
  ctx: RulesContext,
  request: RulePanelRequest,
): CardResult {
  const { groupId } = request;
  const config = ctx.configStore.get(groupId);
  const choice = (id: string, label: string, value: string) =>
    ruleChoiceButton(groupId, {
      id: `decision-${id}`,
      label,
      field: "joinDecision",
      panel: "decision",
      value,
      selected: config.joinDecision === value,
    });
  return rulePanelCard(
    ctx,
    request,
    "群规则 · 入群审核",
    [
      ruleInheritanceLine(ctx, groupId, "joinDecision"),
      `**回答正则**：${config.joinAnswerPattern || "（未设置，用指令按钮设置）"}`,
      "**要求在名单**：和后台「群规则」中导入的本群名单核对，不一致的转人工审批。",
    ],
    [
      [
        choice("manual", "人工", "manual"),
        choice("match", "命中通过", "approve_on_match"),
        choice("reject", "命中拒绝", "reject_on_match"),
      ],
      [
        choice("auto", "全自动", "auto_approve"),
        choice("mismatch", "未命中拒绝", "reject_on_mismatch"),
      ],
      [
        ruleToggleButton(groupId, {
          id: "requireClass",
          label: "要求班级",
          field: "joinRequireClass",
          panel: "decision",
          enabled: config.joinRequireClass,
        }),
        ruleToggleButton(groupId, {
          id: "requireName",
          label: "要求姓名",
          field: "joinRequireName",
          panel: "decision",
          enabled: config.joinRequireName,
        }),
      ],
      [
        ruleToggleButton(groupId, {
          id: "requireListed",
          label: "要求在名单",
          field: "joinRequireListed",
          panel: "decision",
          enabled: config.joinRequireListed,
        }),
      ],
      [
        ruleRestoreButton(groupId, "decision"),
        ruleBackButton(groupId),
      ],
    ],
  );
}

/** 子卡：违规处理（**多选** 警告 / 撤回 / 禁言 / 踢出 / 拉黑 + 禁言时长）。 */
function punishPanel(ctx: RulesContext, request: RulePanelRequest): CardResult {
  const { groupId } = request;
  const { punishActions, muteDurationSeconds } = ctx.configStore.get(groupId);
  // 动作开关走独立回调 `punishToggle`：一次只翻转五个动作里的一个
  const action = (key: PunishActionKey) =>
    viewButton(
      `punish-${key}`,
      `${PUNISH_ACTION_LABELS[key]} ${punishActions[key] ? "开" : "关"}`,
      "rules",
      "punishToggle",
      groupId,
      key,
    );
  const duration = (seconds: number, label: string) =>
    ruleChoiceButton(groupId, {
      id: `mute-${seconds}`,
      label,
      field: "muteDurationSeconds",
      panel: "punish",
      value: String(seconds),
      selected: muteDurationSeconds === seconds,
    });
  return rulePanelCard(
    ctx,
    request,
    "群规则 · 违规处理",
    [
      ruleInheritanceLine(ctx, groupId, "punishActions"),
      `**当前动作**：${describePunishActions(punishActions)}（点击按钮切换，可多选）`,
      `**禁言时长**：${formatDuration(muteDurationSeconds)}`,
      "**拉黑**：仅加入本群黑名单并尝试官方拉黑，**不会自动移出群**（官方要求目标不在群中）。",
    ],
    [
      [action("warn"), action("recall"), action("mute")],
      [action("kick"), action("blacklist")],
      [duration(60, "1分钟"), duration(600, "10分钟"), duration(3600, "1小时")],
      [rulePanelButton(groupId, "regex", "正则白名单", "regex-panel")],
      [ruleRestoreButton(groupId, "punish"), ruleBackButton(groupId)],
    ],
  );
}

/**
 * 子卡：迎新（§H5，**仅群内**欢迎，不发私信）。
 *
 * 单独一张子卡是因为「更多设置」已经占满 5 行（卡片键盘上限）。
 */
function welcomePanel(ctx: RulesContext, request: RulePanelRequest): CardResult {
  const { groupId } = request;
  const { welcomeEnabled, welcomeMessage, welcomeButtons, groupRulesText } =
    ctx.configStore.get(groupId);
  return rulePanelCard(
    ctx,
    request,
    "群规则 · 迎新",
    [
      `**迎新**：${welcomeEnabled ? "开" : "关"}（仅群内欢迎，不发私信）`,
      `**欢迎语**：${welcomeMessage || "（未设置）"}`,
      "`{成员}` 会替换为 @ 该成员；发送时先发送纯文本，再发送欢迎卡片（均失败时仅记录日志）。",
      `**按钮**：${welcomeButtons ? "开" : "关"}（欢迎卡片带「查看群规 / 填写资料 / 查看活动」）`,
      `**群规内容**：${groupRulesText ? `已填 ${groupRulesText.length} 字` : "（未设置，不显示「查看群规」）"}`,
    ],
    [
      [
        ruleToggleButton(groupId, {
          id: "welcome",
          label: "迎新",
          field: "welcomeEnabled",
          panel: "welcome",
          enabled: welcomeEnabled,
        }),
        actionButton("welcome-message", "欢迎语", "/rules set welcomeMessage "),
      ],
      [
        ruleToggleButton(groupId, {
          id: "welcome-buttons",
          label: "按钮",
          field: "welcomeButtons",
          panel: "welcome",
          enabled: welcomeButtons,
        }),
        actionButton("group-rules", "群规内容", "/rules set groupRulesText "),
      ],
      [
        ruleRestoreButton(groupId, "welcome"),
        rulePanelButton(groupId, "more", "返回更多", "back"),
      ],
    ],
  );
}

/** 子卡：刷屏、广告、屡犯加重的开关；条数、时长等细项在后台或用指令改。 */
function guardPanel(ctx: RulesContext, request: RulePanelRequest): CardResult {
  const { groupId } = request;
  const config = ctx.configStore.get(groupId);
  const toggle = (
    label: string,
    field:
      | "floodEnabled"
      | "blockLinks"
      | "blockGroupNumbers"
      | "blockCards"
      | "escalationEnabled",
  ) =>
    ruleToggleButton(groupId, {
      id: field,
      label,
      field,
      panel: "guard",
      enabled: config[field],
    });
  const repeats =
    config.floodMaxRepeats > 0
      ? `，或 1 分钟内重复 ${config.floodMaxRepeats} 次`
      : "";
  return rulePanelCard(
    ctx,
    request,
    "群规则 · 刷屏广告",
    [
      `**刷屏**：${config.floodWindowSeconds} 秒内发满 ${config.floodMaxMessages} 条${repeats} → ${describePunishActions(config.floodActions)}`,
      `**广告**：${config.adNewcomerDays > 0 ? `仅检查入群不满 ${config.adNewcomerDays} 天的人` : "检查所有成员"} → ${describePunishActions(config.adActions)} · 放行 ${config.allowedHosts.length} 个网址`,
      `**屡犯加重**：${config.escalationDays} 天内 ${describeEscalationSteps(config.escalationSteps)}`,
      "审核员、QQ 群管理员和用户白名单不受影响。条数、时长和允许的网址在管理后台「群规则」中修改。",
    ],
    [
      [toggle("刷屏", "floodEnabled"), toggle("加重", "escalationEnabled")],
      [toggle("链接", "blockLinks"), toggle("群号", "blockGroupNumbers")],
      [toggle("卡片", "blockCards")],
      [
        ruleRestoreButton(groupId, "guard", { fields: "all" }),
        ruleBackButton(groupId),
      ],
    ],
  );
}

/** 子卡：更多设置（其它子卡放不下的字段）。 */
function morePanel(ctx: RulesContext, request: RulePanelRequest): CardResult {
  const { groupId } = request;
  const config = ctx.configStore.get(groupId);
  const toggle = (
    id: string,
    label: string,
    field: RuleButtonField,
    enabled: boolean,
  ) => ruleToggleButton(groupId, { id, label, field, panel: "more", enabled });
  return rulePanelCard(
    ctx,
    request,
    "群规则 · 更多设置",
    [
      ruleInheritanceLine(ctx, groupId, "enabled"),
      `**警告文案**：${config.warningMessage}`,
      `**禁言时长**：${formatDuration(config.muteDurationSeconds)} · **回答正则**：${config.joinAnswerPattern || "（未设置）"}`,
      `**消息保留**：${
        config.rawMessageRetentionDays > 0
          ? `${config.rawMessageRetentionDays} 天`
          : "不保留原始消息"
      }`,
      `**申请超时提醒**：${config.joinRemindHours > 0 ? `${config.joinRemindHours} 小时未处理时私信提醒审核员` : "关"}（\`/rules set joinRemindHours <小时>\`）`,
      "要求班级 / 要求姓名见「入群审核」子卡；关键词见「关键词」子卡；迎新见「迎新」子卡。",
    ],
    [
      [
        toggle("enabled", "机器人", "enabled", config.enabled),
        toggle("autoApprove", "自动通过", "autoApprove", config.autoApproveJoin),
      ],
      [
        toggle(
          "notifyAuto",
          "处理通知",
          "notifyAutoApproved",
          config.notifyAutoApproved,
        ),
        toggle(
          "joinNotify",
          "审核意见",
          "joinReviewOpinion",
          config.joinReviewOpinion,
        ),
      ],
      [
        actionButton("warning", "警告文案", "/rules set warning "),
        actionButton("keyword-manual", "关键词", "/rules set keywords "),
        rulePanelButton(groupId, "welcome", "迎新"),
      ],
      [
        actionButton("mute-custom", "禁言时长", "/rules set muteDuration "),
        actionButton("answer-pattern", "回答正则", "/rules set joinAnswerPattern "),
        actionButton("retention", "消息保留", "/rules set rawMessageRetentionDays "),
      ],
      [ruleRestoreButton(groupId, "more"), ruleBackButton(groupId)],
    ],
  );
}
