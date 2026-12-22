import { valueOf, type Provider } from "../../kernel/provider.js";

/** 一条申诉当前的值班审核员。 */
export interface AppealAssignment {
  holderId: string;
  /** 已经轮到第几个人（1 = 第一位；每转派一次 +1）。 */
  attempt: number;
  assignedAt: number;
}

export type AppealForward =
  /** 还没到转派时间，或没有人可轮。 */
  | { kind: "none" }
  /** 没有值班记录（进程刚重启）：已重新指定第一位，不用再推送。 */
  | { kind: "restarted" }
  /** 转给下一位。 */
  | { kind: "forwarded"; assignment: AppealAssignment }
  /** 所有审核员都轮过了。 */
  | { kind: "exhausted"; attempts: number };

/**
 * 申诉派单（§B8）：审核员**轮单**，一次只由一位负责，超过 `holdMs` 未处理就转给下一位。
 *
 * 只决定「该谁处理」，不发消息；状态在内存里，进程重启后从头派。
 */
export class AppealRotation {
  private readonly assignments = new Map<string, AppealAssignment>();
  /** 每条申诉已经派给过谁（判断是否轮完一圈）。 */
  private readonly assigned = new Map<string, Set<string>>();
  /** 每个群的下一个值班起点（让多条申诉轮流落在不同人身上）。 */
  private readonly groupCursor = new Map<string, number>();

  public constructor(
    /** 单人持有时间（毫秒）；`<= 0` 表示不自动转派。 */
    private readonly holdMs: Provider<number>,
    private readonly now: () => number,
  ) {}

  public holderOf(appealId: string): string | undefined {
    return this.assignments.get(appealId)?.holderId;
  }

  /** 清掉已处理申诉的值班记录（避免内存无限增长）。 */
  public release(appealId: string): void {
    this.assignments.delete(appealId);
    this.assigned.delete(appealId);
  }

  /** 首次派单：按群内游标取一位，游标前进。 */
  public assignFirst(
    groupId: string,
    appealId: string,
    moderators: readonly string[],
  ): AppealAssignment | undefined {
    if (moderators.length === 0) {
      return undefined;
    }
    const cursor = this.groupCursor.get(groupId) ?? 0;
    this.groupCursor.set(groupId, cursor + 1);
    return this.assign(appealId, moderators[cursor % moderators.length]!, 1);
  }

  /** 超时则转给当前值班人之后、还没派过的下一位（到末尾绕回开头）；都派过就不再转，等有人处理。 */
  public forwardIfStale(
    groupId: string,
    appealId: string,
    moderators: readonly string[],
  ): AppealForward {
    const holdMs = valueOf(this.holdMs);
    if (holdMs <= 0 || moderators.length === 0) {
      return { kind: "none" };
    }
    const current = this.assignments.get(appealId);
    if (!current) {
      this.assignFirst(groupId, appealId, moderators);
      return { kind: "restarted" };
    }
    if (this.now() - current.assignedAt < holdMs) {
      return { kind: "none" };
    }
    // 当前值班人已不在列表里时 indexOf 为 -1，正好从第一位开始
    const start = moderators.indexOf(current.holderId) + 1;
    const assigned = this.assigned.get(appealId);
    const next = [...moderators.slice(start), ...moderators.slice(0, start)].find(
      (userId) => !assigned?.has(userId),
    );
    if (next === undefined) {
      this.assign(appealId, current.holderId, current.attempt);
      return { kind: "exhausted", attempts: current.attempt };
    }
    return {
      kind: "forwarded",
      assignment: this.assign(appealId, next, current.attempt + 1),
    };
  }

  private assign(
    appealId: string,
    holderId: string,
    attempt: number,
  ): AppealAssignment {
    const assignment = { holderId, attempt, assignedAt: this.now() };
    this.assignments.set(appealId, assignment);
    const assigned = this.assigned.get(appealId) ?? new Set<string>();
    this.assigned.set(appealId, assigned.add(holderId));
    return assignment;
  }
}
