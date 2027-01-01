import { formatDuration } from "../../kernel/duration.js";
import type { ActiveSchedule } from "./groupConfig.js";
import { describePunishActions, type PunishActions } from "./groupConfigCore.js";
import { ruleFieldLabel, ruleValueLabel } from "./ruleFields.js";
import {
  describeScheduleTime,
  type RuleSchedule,
  type ScheduledRules,
} from "./ruleSchedules.js";

/** 时段规则的中文写法：卡片、审计和后台回执共用。 */

function describeValue(field: string, value: unknown): string {
  if (typeof value === "boolean") {
    return value ? "开" : "关";
  }
  if (typeof value === "object" && value !== null) {
    return describePunishActions(value as PunishActions);
  }
  return field === "muteDurationSeconds"
    ? formatDuration(Number(value))
    : ruleValueLabel(field, String(value));
}

export function describeScheduledRules(rules: ScheduledRules): string {
  return Object.entries(rules)
    .map(([field, value]) => `${ruleFieldLabel(field)} ${describeValue(field, value)}`)
    .join("，");
}

export function describeSchedules(schedules: readonly RuleSchedule[]): string {
  return schedules.length === 0
    ? "全天相同"
    : schedules
        .map(
          (schedule) =>
            `${describeScheduleTime(schedule)}（${describeScheduledRules(schedule.set)}）`,
        )
        .join("；");
}

export function describeActiveSchedule(active: ActiveSchedule | undefined): string {
  if (!active) {
    return "使用默认规则";
  }
  return Object.keys(active.rules).length > 0
    ? `处于时段「${describeScheduleTime(active.schedule)}」，${describeScheduledRules(active.rules)}`
    : `处于时段「${describeScheduleTime(active.schedule)}」，但相关项在本群均有单独设置，仍使用本群设置`;
}
