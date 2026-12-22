import { ESCALATION_WARN, ESCALATION_KICK } from "../rules/groupConfigCore.js";

/** 屡犯加重：按一段时间内第几次违规，决定这次是警告、禁言多久还是移出群。 */

/** 间隔不到一分钟的算同一次：本人还没来得及看到提醒，不能连跳几级。 */
const SAME_OFFENSE_MS = 60_000;

export type EscalationStep =
  | { readonly kind: "warn" }
  | { readonly kind: "mute"; readonly seconds: number }
  | { readonly kind: "kick" };

export interface Escalation {
  /** 这是第几次（从 1 开始）。 */
  readonly level: number;
  readonly step: EscalationStep;
}

/** @param earlier 统计期内仍然有效的违规时间（已解除、申诉通过的不要传进来）。 */
export function escalationFor(
  earlier: readonly Date[],
  now: Date,
  steps: readonly string[],
): Escalation {
  const times = [...earlier, now]
    .map((date) => date.getTime())
    .sort((left, right) => left - right);
  let level = 0;
  let startedAt = Number.NEGATIVE_INFINITY;
  for (const time of times) {
    if (time - startedAt >= SAME_OFFENSE_MS) {
      level += 1;
      startedAt = time;
    }
  }
  return { level, step: toStep(steps[Math.min(level, steps.length) - 1]) };
}

function toStep(raw: string | undefined): EscalationStep {
  if (raw === ESCALATION_KICK) {
    return { kind: "kick" };
  }
  return raw === undefined || raw === ESCALATION_WARN
    ? { kind: "warn" }
    : { kind: "mute", seconds: Number(raw) };
}
