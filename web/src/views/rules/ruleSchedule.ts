/** 时段规则的数据与换算（纯函数）。 */

import {
  describeRuleText,
  ruleField,
  ruleTextToValue,
  ruleValueToText,
  type RuleFieldDef,
} from "@/views/rules/ruleFields";

/** 后端保存的一个时段。 */
export interface RuleSchedule {
  start: string;
  end: string;
  /** 星期几开始（0 = 周日）；空 = 每天。 */
  days: number[];
  set: Record<string, unknown>;
}

/** 编辑中的一个时段：每项规则存的是控件里的文本。 */
export interface ScheduleDraft {
  start: string;
  end: string;
  days: number[];
  texts: Record<string, string>;
}

/** 跟后端的 `SCHEDULE_FIELDS`、`SCHEDULE_MAX_COUNT` 一致。 */
export const SCHEDULE_FIELDS = [
  "floodEnabled",
  "floodMaxMessages",
  "floodWindowSeconds",
  "floodMaxRepeats",
  "floodActions",
  "blockLinks",
  "blockGroupNumbers",
  "blockCards",
  "adNewcomerDays",
  "adActions",
  "wordFilterEnabled",
  "punishActions",
  "muteDurationSeconds",
  "escalationEnabled",
  "joinDecision",
] as const;
export const SCHEDULE_MAX_COUNT = 6;

/** 从周一排起。 */
export const WEEKDAYS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: "周一" },
  { value: 2, label: "周二" },
  { value: 3, label: "周三" },
  { value: 4, label: "周四" },
  { value: 5, label: "周五" },
  { value: 6, label: "周六" },
  { value: 0, label: "周日" },
];

export function toDraft({ start, end, days, set }: RuleSchedule): ScheduleDraft {
  return {
    start,
    end,
    days: [...days],
    texts: Object.fromEntries(
      Object.entries(set).map(([field, value]) => {
        const def = ruleField(field);
        return [field, def ? ruleValueToText(def, value) : String(value)];
      }),
    ),
  };
}

/** 提交给后端的写法：每一项和单独设置时一样。 */
export function toPayload(drafts: readonly ScheduleDraft[]): string {
  return JSON.stringify(
    drafts.map(({ start, end, days, texts }) => ({
      start,
      end,
      days,
      set: Object.fromEntries(
        Object.entries(texts).map(([field, text]) => {
          const def = ruleField(field);
          return [field, def ? ruleTextToValue(def, text) : text];
        }),
      ),
    })),
  );
}

/** `每天 23:00 到次日 07:00`。 */
export function scheduleTimeText({
  start,
  end,
  days,
}: Pick<RuleSchedule, "start" | "end" | "days">): string {
  const when =
    days.length === 0 || days.length === 7
      ? "每天"
      : WEEKDAYS.filter((day) => days.includes(day.value))
          .map((day) => day.label)
          .join("、");
  if (start === "00:00" && end === "00:00") {
    return `${when}全天`;
  }
  return `${when} ${start} 到${end <= start ? "次日" : ""} ${end}`;
}

export function rulesText(rules: Record<string, unknown>): string {
  return Object.entries(rules)
    .map(([field, value]) => {
      const def: RuleFieldDef | undefined = ruleField(field);
      return def
        ? `${def.label}：${describeRuleText(def, ruleValueToText(def, value))}`
        : field;
    })
    .join("，");
}

export function schedulesText(value: unknown): string {
  const schedules = Array.isArray(value) ? (value as RuleSchedule[]) : [];
  return schedules.length === 0
    ? "全天一样"
    : schedules
        .map((schedule) => `${scheduleTimeText(schedule)}（${rulesText(schedule.set)}）`)
        .join("；");
}
