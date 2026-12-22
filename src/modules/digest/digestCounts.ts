import type { ActivityRegistration } from "../activity/activity.js";
import type { JoinRequest } from "../join/joinAudit.js";
import type { AppealRecord } from "../sanctions/appealRepository.js";
import type { PunishmentRecord } from "../sanctions/punishmentRepository.js";

/** 小结里的四个数：前两个是现在还没处理的，后两个是这段时间新增的。 */
export interface DigestCounts {
  pendingJoins: number;
  pendingAppeals: number;
  punishments: number;
  registrations: number;
}

/** 统计时段：含 `from`，不含 `to`。 */
export interface DigestRange {
  from: Date;
  to: Date;
}

export interface DigestSource {
  pendingJoins: readonly Pick<JoinRequest, "groupId">[];
  pendingAppeals: readonly Pick<AppealRecord, "groupId">[];
  punishments: readonly Pick<PunishmentRecord, "groupId" | "createdAt">[];
  registrations: readonly Pick<ActivityRegistration, "groupId" | "createdAt">[];
}

/** 按群计数；四项都是 0 的群不出现在结果里。 */
export function countByGroup(
  source: DigestSource,
  { from, to }: DigestRange,
): Map<string, DigestCounts> {
  const groups = new Map<string, DigestCounts>();
  const add = (groupId: string, field: keyof DigestCounts): void => {
    const counts = groups.get(groupId) ?? emptyCounts();
    counts[field] += 1;
    groups.set(groupId, counts);
  };
  const inRange = ({ createdAt }: { createdAt: Date }): boolean =>
    createdAt >= from && createdAt < to;

  for (const { groupId } of source.pendingJoins) {
    add(groupId, "pendingJoins");
  }
  for (const { groupId } of source.pendingAppeals) {
    add(groupId, "pendingAppeals");
  }
  for (const { groupId } of source.punishments.filter(inRange)) {
    add(groupId, "punishments");
  }
  for (const { groupId } of source.registrations.filter(inRange)) {
    add(groupId, "registrations");
  }
  return groups;
}

export function sumCounts(all: Iterable<DigestCounts>): DigestCounts {
  const total = emptyCounts();
  for (const counts of all) {
    total.pendingJoins += counts.pendingJoins;
    total.pendingAppeals += counts.pendingAppeals;
    total.punishments += counts.punishments;
    total.registrations += counts.registrations;
  }
  return total;
}

function emptyCounts(): DigestCounts {
  return { pendingJoins: 0, pendingAppeals: 0, punishments: 0, registrations: 0 };
}
