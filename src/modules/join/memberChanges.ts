import type { WriteQueue } from "../../infra/db/writeQueue.js";
import { isUnknownOutcomeError } from "../../infra/qq/qqOfficialError.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import type {
  MemberChange,
  MemberChangeRepository,
} from "./memberChangeRepository.js";

/** 机器人移出成员后，多久内收到的离群事件算它移出的。 */
const REMOVAL_WINDOW_MS = 10 * 60_000;
/** 同一人在同一群连续两次同样的变动，间隔这么短就是事件重投。 */
const REPEAT_WINDOW_MS = 5 * 60_000;

/** 最近一次离开。 */
export interface Departure {
  at: Date;
  /** 是机器人移出的；否则 QQ 没说明是自己退的还是被人移出的。 */
  byBot: boolean;
}

export interface MemberChangeServiceOptions {
  repository?: MemberChangeRepository | undefined;
  queue?: WriteQueue | undefined;
  now?: () => Date;
}

/**
 * 群成员进出记录：统计每天进出人数，并在有人再次申请时提示曾离开过。
 *
 * 只有机器人在线、版本支持之后的事件才有记录；内存为准、写穿透落库。
 */
export class MemberChangeService {
  /** 群 → 用户 → 按时间从早到晚的变动。 */
  private readonly groups = new Map<string, Map<string, MemberChange[]>>();
  /** 机器人刚移出、还没等到离群事件的人。 */
  private readonly removals = new Map<string, number>();
  private readonly now: () => Date;

  public constructor(private readonly options: MemberChangeServiceOptions = {}) {
    this.now = options.now ?? (() => new Date());
  }

  public async load(): Promise<void> {
    const { repository } = this.options;
    if (!repository) {
      return;
    }
    const changes = await repository.findAll();
    this.groups.clear();
    for (const change of changes) {
      this.insert(change);
    }
  }

  public recordJoin(groupId: string, userId: string, at: Date): void {
    this.record({ groupId, userId, kind: "join", at });
  }

  public recordLeave(groupId: string, userId: string, at: Date): void {
    const key = removalKey(groupId, userId);
    const removedAt = this.removals.get(key);
    this.removals.delete(key);
    const byBot =
      removedAt !== undefined &&
      this.now().getTime() - removedAt <= REMOVAL_WINDOW_MS;
    this.record({ groupId, userId, kind: byBot ? "removed" : "leave", at });
  }

  /**
   * 包住机器人的移出操作，好把随后的离群事件认成「机器人移出」。
   *
   * 调用前就记下：事件可能比接口返回更早到。
   */
  public async trackRemoval<T>(
    groupId: string,
    userId: string,
    remove: () => Promise<T>,
  ): Promise<T> {
    const now = this.now().getTime();
    for (const [key, at] of this.removals) {
      if (now - at > REMOVAL_WINDOW_MS) {
        this.removals.delete(key);
      }
    }
    const key = removalKey(groupId, userId);
    this.removals.set(key, now);
    try {
      return await remove();
    } catch (error) {
      if (!isUnknownOutcomeError(error)) {
        this.removals.delete(key);
      }
      throw error;
    }
  }

  /** 最近一次进群时间；没有记录（例如在开始记录之前就进群）返回 `undefined`。 */
  public lastJoinedAt(groupId: string, userId: string): Date | undefined {
    return this.of(groupId, userId)
      .filter(({ kind }) => kind === "join")
      .at(-1)?.at;
  }

  /** 最近一次离开本群；没有记录返回 `undefined`。 */
  public lastDeparture(groupId: string, userId: string): Departure | undefined {
    const change = this.of(groupId, userId)
      .filter(({ kind }) => kind !== "join")
      .at(-1);
    return change && { at: change.at, byBot: change.kind === "removed" };
  }

  /** 全部记录（报表用），不保证顺序。 */
  public listAll(): MemberChange[] {
    return [...this.groups.values()].flatMap((users) =>
      [...users.values()].flat(),
    );
  }

  /** 删掉过期记录；返回删除条数。 */
  public async pruneOlderThan(cutoff: Date): Promise<number> {
    let removed = 0;
    for (const users of this.groups.values()) {
      for (const [userId, changes] of users) {
        const kept = changes.filter(({ at }) => at >= cutoff);
        removed += changes.length - kept.length;
        if (kept.length > 0) {
          users.set(userId, kept);
        } else {
          users.delete(userId);
        }
      }
    }
    const { repository, queue } = this.options;
    if (removed > 0 && repository) {
      queue?.enqueue("memberChange.prune", () =>
        repository.deleteOlderThan(cutoff),
      );
      await queue?.flush();
    }
    return removed;
  }

  private record(change: MemberChange): void {
    const known = this.of(change.groupId, change.userId);
    // 只和前后紧挨着的比：中间夹着相反的一次，说明确实又进出了一回
    const repeated = [
      known.filter(({ at }) => at <= change.at).at(-1),
      known.find(({ at }) => at > change.at),
    ].some(
      (near) =>
        near !== undefined &&
        (near.kind === "join") === (change.kind === "join") &&
        Math.abs(near.at.getTime() - change.at.getTime()) < REPEAT_WINDOW_MS,
    );
    if (repeated) {
      return;
    }
    this.insert(change);
    const { repository, queue } = this.options;
    if (repository) {
      queue?.enqueue("memberChange.save", () => repository.save(change));
    }
  }

  private insert(change: MemberChange): void {
    const users = this.groups.get(change.groupId) ?? new Map<string, MemberChange[]>();
    this.groups.set(change.groupId, users);
    users.set(
      change.userId,
      [...(users.get(change.userId) ?? []), change].sort(
        (left, right) => left.at.getTime() - right.at.getTime(),
      ),
    );
  }

  private of(groupId: string, userId: string): readonly MemberChange[] {
    return this.groups.get(groupId)?.get(userId) ?? [];
  }
}

/** 卡片上的一行提示：什么时候离开过、是不是机器人移出的。 */
export function departureLine({ at, byBot }: Departure): string {
  const time = formatDisplayTime(at);
  return byBot
    ? `**曾被机器人移出本群**：${time}`
    : `**曾离开本群**：${time}（QQ 不说明是自己退的还是被移出的）`;
}

function removalKey(groupId: string, userId: string): string {
  return `${groupId}\n${userId}`;
}
