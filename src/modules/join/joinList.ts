import type { WriteQueue } from "../../infra/db/writeQueue.js";
import { getLogger } from "../../kernel/logger.js";
import {
  indexJoinList,
  matchJoinList,
  type JoinListCheck,
  type JoinListIndex,
  type JoinListQuery,
} from "./joinListMatch.js";
import type {
  JoinList,
  JoinListEntry,
  JoinListRepository,
} from "./joinListRepository.js";

const log = getLogger("join-list");

export const JOIN_LIST_MAX_ENTRIES = 5_000;
/** 名单最多保留多久；要用更久就到期前再延长。 */
export const JOIN_LIST_MAX_KEEP_DAYS = 180;
const MAX_NAME_LENGTH = 40;
const MAX_CLASS_LENGTH = 60;
const DAY_MS = 24 * 60 * 60 * 1_000;

/** 名单概况：只有数量，不含任何人的姓名。 */
export interface JoinListSummary {
  groupId: string;
  total: number;
  /** 每个班多少人，人多的在前；没写班级的归到空字符串。 */
  classes: Array<{ className: string; count: number }>;
  uploadedBy: string;
  uploadedAt: Date;
  deleteAt: Date;
}

export interface JoinListServiceOptions {
  repository?: JoinListRepository | undefined;
  queue?: WriteQueue | undefined;
  now?: () => Date;
}

/**
 * 各群的入群名单：导入后只用来核对，没有任何接口能把里面的人列出来。
 *
 * 过了删除时间立刻不再使用，由周期任务从数据库删掉。日志里只写数量。
 */
export class JoinListService {
  private readonly lists = new Map<
    string,
    { list: JoinList; index: JoinListIndex }
  >();
  private readonly now: () => Date;

  public constructor(private readonly options: JoinListServiceOptions = {}) {
    this.now = options.now ?? (() => new Date());
  }

  public async load(): Promise<void> {
    const lists = (await this.options.repository?.findAll()) ?? [];
    this.lists.clear();
    for (const list of lists) {
      this.remember(list);
    }
  }

  public has(groupId: string): boolean {
    return this.active(groupId) !== undefined;
  }

  public summary(groupId: string): JoinListSummary | undefined {
    const list = this.active(groupId)?.list;
    if (!list) {
      return undefined;
    }
    const counts = new Map<string, number>();
    for (const { className } of list.entries) {
      counts.set(className, (counts.get(className) ?? 0) + 1);
    }
    return {
      groupId,
      total: list.entries.length,
      classes: [...counts]
        .map(([className, count]) => ({ className, count }))
        .sort(
          (left, right) =>
            right.count - left.count ||
            left.className.localeCompare(right.className, "zh"),
        ),
      uploadedBy: list.uploadedBy,
      uploadedAt: list.uploadedAt,
      deleteAt: list.deleteAt,
    };
  }

  /** 整份替换；内容不合格时抛出中文说明，原名单不变。 */
  public replace(
    groupId: string,
    entries: readonly JoinListEntry[],
    keepDays: number,
    actorId: string,
  ): JoinListSummary {
    const cleaned = cleanEntries(entries);
    const now = this.now();
    this.save({
      groupId,
      entries: cleaned,
      uploadedBy: actorId,
      uploadedAt: now,
      deleteAt: deleteTime(now, keepDays),
    });
    log.info("join list replaced", { groupId, total: cleaned.length, keepDays });
    return this.summary(groupId)!;
  }

  /** 从现在起再保留 `keepDays` 天；没有名单时返回 `undefined`。 */
  public keepFor(
    groupId: string,
    keepDays: number,
  ): JoinListSummary | undefined {
    const list = this.active(groupId)?.list;
    if (!list) {
      return undefined;
    }
    this.save({ ...list, deleteAt: deleteTime(this.now(), keepDays) });
    log.info("join list retention changed", { groupId, keepDays });
    return this.summary(groupId);
  }

  /** 立即删除；返回删掉多少人，没有名单返回 0。 */
  public remove(groupId: string): number {
    const total = this.active(groupId)?.list.entries.length ?? 0;
    this.drop(groupId);
    return total;
  }

  /** 删掉到期的名单，返回涉及的群和人数。 */
  public removeExpired(): Array<{ groupId: string; total: number }> {
    const now = this.now();
    const expired = [...this.lists.values()]
      .filter(({ list }) => list.deleteAt <= now)
      .map(({ list }) => ({
        groupId: list.groupId,
        total: list.entries.length,
      }));
    for (const { groupId, total } of expired) {
      this.drop(groupId);
      log.info("expired join list removed", { groupId, total });
    }
    return expired;
  }

  public check(
    groupId: string,
    query: JoinListQuery,
  ): JoinListCheck | undefined {
    const active = this.active(groupId);
    return active && matchJoinList(active.index, query);
  }

  private active(groupId: string) {
    const held = this.lists.get(groupId);
    return held && held.list.deleteAt > this.now() ? held : undefined;
  }

  private remember(list: JoinList): void {
    this.lists.set(list.groupId, { list, index: indexJoinList(list.entries) });
  }

  private save(list: JoinList): void {
    this.remember(list);
    const { repository, queue } = this.options;
    if (repository) {
      queue?.enqueue("joinList.save", () => repository.save(list));
    }
  }

  private drop(groupId: string): void {
    if (!this.lists.delete(groupId)) {
      return;
    }
    const { repository, queue } = this.options;
    if (repository) {
      queue?.enqueue("joinList.delete", () => repository.delete(groupId));
    }
  }
}

function deleteTime(now: Date, keepDays: number): Date {
  if (
    !Number.isInteger(keepDays) ||
    keepDays < 1 ||
    keepDays > JOIN_LIST_MAX_KEEP_DAYS
  ) {
    throw new Error(`保留天数需要 1 到 ${JOIN_LIST_MAX_KEEP_DAYS} 的整数`);
  }
  return new Date(now.getTime() + keepDays * DAY_MS);
}

/** 去空白、去掉完全重复的行。 */
function cleanEntries(entries: readonly JoinListEntry[]): JoinListEntry[] {
  const seen = new Map<string, JoinListEntry>();
  for (const [index, entry] of entries.entries()) {
    const name = entry.name.replace(/\s+/gu, " ").trim();
    const className = entry.className.replace(/\s+/gu, " ").trim();
    if (name === "") {
      throw new Error(`第 ${index + 1} 行没有姓名`);
    }
    if (name.length > MAX_NAME_LENGTH || className.length > MAX_CLASS_LENGTH) {
      throw new Error(`第 ${index + 1} 行的姓名或班级太长`);
    }
    seen.set(`${name}\n${className}`, { name, className });
  }
  if (seen.size === 0) {
    throw new Error("名单是空的");
  }
  if (seen.size > JOIN_LIST_MAX_ENTRIES) {
    throw new Error(`名单最多 ${JOIN_LIST_MAX_ENTRIES} 人`);
  }
  return [...seen.values()];
}
