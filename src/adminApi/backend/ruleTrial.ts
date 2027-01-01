import { JoinDecisionMode } from "../../kernel/enums.js";
import { describeJoinListCheck } from "../../modules/join/joinListMatch.js";
import type { JoinEvaluation } from "../../modules/join/joinRules.js";
import { describePlan } from "../../modules/moderation/messageGuard.js";
import type { PassReason } from "../../modules/moderation/messageVerdict.js";
import type { EffectiveGroupConfig } from "../../modules/rules/groupConfig.js";
import { ruleValueLabel } from "../../modules/rules/ruleFormat.js";
import { describeScheduleTime } from "../../modules/rules/ruleSchedules.js";
import type { AdminApiRulesReaders } from "../contract/index.js";
import { requireService, type AdminApiBackendContext } from "./context.js";

const PASS_REASONS: Record<PassReason, string> = {
  disabled: "该群未启用机器人，或关键词、刷屏、广告检查均未开启。",
  exempt: "审核员不受检查。",
  whitelisted: "在「不审核的成员」名单中。",
  no_match: "未命中任何规则。",
};

/**
 * 规则试一试：和线上用同一套判断，只给结果和原因。
 *
 * 输入的内容不保存、不写审计、不进日志。
 */
export function createRuleTrial({
  deps,
  now,
}: AdminApiBackendContext): Required<
  Pick<AdminApiRulesReaders, "tryRuleMessage" | "tryRuleJoin">
> {
  const scheduleOf = (groupId: string, at: Date): { schedule?: string } => {
    const active = deps.configStore.activeSchedule(groupId, at);
    return active ? { schedule: describeScheduleTime(active.schedule) } : {};
  };

  return {
    tryRuleMessage: async ({ groupId, text, newcomer, offenses, at = now() }) => {
      const guard = requireService(
        deps.messageGuard,
        "当前进程无法测试规则（只读巡检模式）。",
      );
      const verdict = guard.preview({ groupId, content: text, at, newcomer, offenses });
      const config = deps.configStore.getAt(groupId, at);
      const base = { notes: messageNotes(config), ...scheduleOf(groupId, at) };
      if (!verdict.hit) {
        return {
          ...base,
          outcome: "pass",
          handling: "",
          reasons: [PASS_REASONS[verdict.reason]],
        };
      }
      const { plan, matches, escalation } = verdict;
      const reasons = [
        ...new Set(matches.map((match) => match.reason)),
        ...(escalation ? [`按屡犯加重计算，为第 ${escalation.level} 次`] : []),
      ];
      if (matches.every((match) => match.suspect)) {
        return { ...base, outcome: "review", handling: "", reasons };
      }
      return plan.warn
        ? { ...base, outcome: "punish", handling: describePlan(plan), reasons }
        : {
            ...base,
            outcome: "pass",
            handling: "",
            reasons: [...reasons, "已命中，但设置为不处理"],
          };
    },

    tryRuleJoin: async ({ groupId, text, at = now() }) => {
      const { action, mode, evaluation, rejectReason } = deps.joinApproval.preview(
        groupId,
        text,
        at,
      );
      const config = deps.configStore.getAt(groupId, at);
      return {
        action,
        recognized: recognizedOf(evaluation),
        missing: evaluation?.missing ?? [],
        reasons: joinReasons(config, mode, evaluation),
        rejectReason,
        ...scheduleOf(groupId, at),
      };
    },
  };
}

function messageNotes(config: EffectiveGroupConfig): string[] {
  if (!config.enabled) {
    return [];
  }
  return [
    ...(config.floodEnabled ? ["刷屏按连续消息数判断，无法通过单条消息测试。"] : []),
    ...(config.blockCards ? ["此处仅支持测试文字和链接，不支持分享卡片。"] : []),
  ];
}

function recognizedOf(
  evaluation: JoinEvaluation | undefined,
): Array<{ label: string; value: string }> {
  return [
    { label: "班级", value: evaluation?.className },
    { label: "姓名", value: evaluation?.name },
    { label: "专业", value: evaluation?.major },
    { label: "学院", value: evaluation?.college },
    { label: "年级", value: evaluation?.year },
  ].flatMap(({ label, value }) => (value ? [{ label, value }] : []));
}

function joinReasons(
  config: EffectiveGroupConfig,
  mode: JoinDecisionMode,
  evaluation: JoinEvaluation | undefined,
): string[] {
  if (!config.enabled) {
    return ["该群未启用机器人，所有申请均需人工审批。"];
  }
  if (!config.joinAuditEnabled) {
    return ["入群审核已关闭，所有申请均需人工审批。"];
  }
  return [
    `处理方式为「${ruleValueLabel("joinDecision", mode)}」。`,
    ...(evaluation?.configIssue && mode !== JoinDecisionMode.Manual
      ? [`${evaluation.configIssue}。`]
      : []),
    ...(evaluation?.listCheck
      ? [`${describeJoinListCheck(evaluation.listCheck)}。`]
      : []),
  ];
}
