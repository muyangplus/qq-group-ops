import type { AuditRecord } from "../kernel/models.js";
import type { JoinRequest } from "../modules/join/joinAudit.js";
import { BLACKLIST_ACTOR, RULES_ACTOR } from "../modules/join/joinReview.js";
import type { AppealRecord } from "../modules/sanctions/appealRepository.js";
import type { AdminApiEntityRef } from "./entityRef.js";

/**
 * 审核员处理统计（ADR-0104）：每个人处理了多少、平均多久。
 *
 * 只用已有记录聚合，按**处理时间**落在报表范围内算：
 * - 入群申请 / 申诉：处理人与处理时间就在记录上，用时 = 处理时间 − 机器人收到的时间；
 * - 处罚：审计里由人做的解除、改禁言、踢出、拉黑，只有次数没有用时。
 *
 * 这是工作量参考，不是排名：按名字排序。直接在 QQ 里处理的机器人不知道是谁，不算进来。
 */
export interface AdminApiReportHandlerRow {
  userId: string;
  user: AdminApiEntityRef;
  joinApproved: number;
  joinRejected: number;
  /** 入群申请平均用时（秒）；没处理过申请时不带。 */
  joinAverageSeconds?: number | undefined;
  appeals: number;
  /** 申诉平均用时（秒）；没处理过申诉时不带。 */
  appealAverageSeconds?: number | undefined;
  /** 人工处置次数：解除 / 改禁言 / 踢出 / 拉黑。 */
  sanctions: number;
}

export interface AdminApiReportHandlers {
  people: AdminApiReportHandlerRow[];
  /** 机器人按入群规则和黑名单自动处理的申请。 */
  robot: { joinApproved: number; joinRejected: number };
}

export interface ReportHandlersInput {
  joinRequests: readonly JoinRequest[];
  appeals: readonly AppealRecord[];
  audit: readonly AuditRecord[];
  entities: { user(userId: string): AdminApiEntityRef };
}

const ROBOT_REVIEWERS: ReadonlySet<string> = new Set([RULES_ACTOR, BLACKLIST_ACTOR]);

const SANCTION_ACTIONS: ReadonlySet<string> = new Set([
  "moderation:release",
  "moderation:mute",
  "moderation:kick",
  "blacklist:add:group",
  "blacklist:add:global",
]);

interface Tally {
  joinApproved: number;
  joinRejected: number;
  joinMs: number;
  appeals: number;
  appealMs: number;
  sanctions: number;
}

export function buildReportHandlers(
  input: ReportHandlersInput,
  /** 这条记录在不在报表的群与时间范围里。 */
  isCovered: (groupId: string, at: Date) => boolean,
): AdminApiReportHandlers {
  const tallies = new Map<string, Tally>();
  const tallyOf = (userId: string): Tally => {
    let tally = tallies.get(userId);
    if (!tally) {
      tally = { joinApproved: 0, joinRejected: 0, joinMs: 0, appeals: 0, appealMs: 0, sanctions: 0 };
      tallies.set(userId, tally);
    }
    return tally;
  };
  const robot = { joinApproved: 0, joinRejected: 0 };

  for (const { groupId, status, createdAt, reviewedAt, reviewerId } of input.joinRequests) {
    if ((status !== "approved" && status !== "rejected") || !reviewerId || !reviewedAt) {
      continue;
    }
    if (!isCovered(groupId, reviewedAt)) {
      continue;
    }
    const field = status === "approved" ? "joinApproved" : "joinRejected";
    if (ROBOT_REVIEWERS.has(reviewerId)) {
      robot[field] += 1;
      continue;
    }
    const tally = tallyOf(reviewerId);
    tally[field] += 1;
    tally.joinMs += elapsedMs(createdAt, reviewedAt);
  }
  for (const { groupId, createdAt, reviewedAt, reviewerId } of input.appeals) {
    if (reviewerId && reviewedAt && isCovered(groupId, reviewedAt)) {
      const tally = tallyOf(reviewerId);
      tally.appeals += 1;
      tally.appealMs += elapsedMs(createdAt, reviewedAt);
    }
  }
  for (const { action, actorId, groupId, createdAt } of input.audit) {
    if (
      SANCTION_ACTIONS.has(action) &&
      !isRobot(actorId) &&
      isCovered(groupId, createdAt)
    ) {
      tallyOf(actorId).sanctions += 1;
    }
  }

  const people = [...tallies].map(([userId, tally]): AdminApiReportHandlerRow => {
    const joins = tally.joinApproved + tally.joinRejected;
    return {
      userId,
      user: input.entities.user(userId),
      joinApproved: tally.joinApproved,
      joinRejected: tally.joinRejected,
      ...(joins > 0 ? { joinAverageSeconds: averageSeconds(tally.joinMs, joins) } : {}),
      appeals: tally.appeals,
      ...(tally.appeals > 0
        ? { appealAverageSeconds: averageSeconds(tally.appealMs, tally.appeals) }
        : {}),
      sanctions: tally.sanctions,
    };
  });
  people.sort(
    (left, right) =>
      left.user.label.localeCompare(right.user.label) ||
      left.userId.localeCompare(right.userId),
  );
  return { people, robot };
}

/** 自动处罚写的是 `bot` / `bot:*`，到期之类的收尾写的是 `system:*`。 */
function isRobot(actorId: string): boolean {
  return actorId === "bot" || actorId.startsWith("bot:") || actorId.startsWith("system:");
}

function elapsedMs(from: Date, to: Date): number {
  return Math.max(0, to.getTime() - from.getTime());
}

function averageSeconds(totalMs: number, count: number): number {
  return Math.round(totalMs / count / 1000);
}
