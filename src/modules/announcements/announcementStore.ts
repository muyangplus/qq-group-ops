import type { WriteQueue } from "../../infra/db/writeQueue.js";
import type { GroupSettingsRepository } from "../rules/groupSettingsRepository.js";
import {
  parseStoredAnnouncements,
  parseStoredFires,
} from "./announcementCodec.js";
import {
  ANNOUNCEMENT_FIRES_KEY,
  ANNOUNCEMENT_SETTING_KEY,
  type AnnouncementFireRecord,
  type ScheduledAnnouncement,
} from "./announcementModel.js";

/** 触发记录留多久、最多留几条（只服务于每小时上限与排查，不需要长期保存）。 */
const FIRE_RETENTION_MS = 24 * 60 * 60 * 1_000;
const FIRE_RETENTION_COUNT = 200;

/**
 * 定时发言的存储（`group_settings` 的「每群一个 JSON 数组」）。
 *
 * 与 `NotifyTopicLevelStore` 同一套做法：内存为准 + `WriteQueue` 写穿透，
 * 老库不用迁移（键值表天然幂等）。
 */
export class ScheduledAnnouncementStore {
  /** 每群的任务，始终按创建时间排好序。 */
  private readonly byGroup = new Map<string, ScheduledAnnouncement[]>();
  private readonly fires = new Map<string, AnnouncementFireRecord[]>();

  public constructor(
    private readonly repository?: GroupSettingsRepository | undefined,
    private readonly queue?: WriteQueue | undefined,
  ) {}

  public async load(): Promise<void> {
    this.byGroup.clear();
    this.fires.clear();
    for (const row of (await this.repository?.findAll()) ?? []) {
      if (row.key === ANNOUNCEMENT_SETTING_KEY) {
        const tasks = parseStoredAnnouncements(row.groupId, row.value);
        this.byGroup.set(row.groupId, sortAnnouncements(tasks));
      } else if (row.key === ANNOUNCEMENT_FIRES_KEY) {
        this.fires.set(row.groupId, parseStoredFires(row.value));
      }
    }
  }

  public async flush(): Promise<void> {
    await this.queue?.flush();
  }

  public list(groupId: string): ScheduledAnnouncement[] {
    return [...(this.byGroup.get(groupId) ?? [])];
  }

  public all(): ScheduledAnnouncement[] {
    return sortAnnouncements([...this.byGroup.values()].flat());
  }

  public find(id: string): ScheduledAnnouncement | undefined {
    for (const tasks of this.byGroup.values()) {
      const found = tasks.find((task) => task.id === id);
      if (found) {
        return found;
      }
    }
    return undefined;
  }

  /** 新增或整体替换一条任务（按 id 覆盖），并落库。 */
  public put(task: ScheduledAnnouncement): void {
    const others = this.list(task.groupId).filter((item) => item.id !== task.id);
    this.replaceGroup(task.groupId, sortAnnouncements([...others, task]));
  }

  /** 记下「这个任务在这一分钟已经触发过」，用于重启后不重发。 */
  public markFired(id: string, minuteKey: string): void {
    const task = this.find(id);
    if (task) {
      this.put({ ...task, lastFiredAt: minuteKey });
    }
  }

  public remove(id: string): ScheduledAnnouncement | undefined {
    const task = this.find(id);
    if (task) {
      this.replaceGroup(
        task.groupId,
        this.list(task.groupId).filter((item) => item.id !== id),
      );
    }
    return task;
  }

  /** 记一条触发记录（每小时上限的判据 + 排查用）。 */
  public recordFire(groupId: string, taskId: string, at: Date): void {
    const cutoff = at.getTime() - FIRE_RETENTION_MS;
    const kept = [
      ...(this.fires.get(groupId) ?? []),
      { taskId, at: at.toISOString() },
    ]
      .filter((fire) => Date.parse(fire.at) >= cutoff)
      .slice(-FIRE_RETENTION_COUNT);
    this.fires.set(groupId, kept);
    this.save("announce.fires.save", groupId, ANNOUNCEMENT_FIRES_KEY, kept);
  }

  public firesSince(groupId: string, since: Date): AnnouncementFireRecord[] {
    return (this.fires.get(groupId) ?? []).filter(
      (fire) => Date.parse(fire.at) >= since.getTime(),
    );
  }

  /** 整群替换并落库；空了就删行，不留 `[]`。 */
  private replaceGroup(
    groupId: string,
    tasks: ScheduledAnnouncement[],
  ): void {
    if (tasks.length > 0) {
      this.byGroup.set(groupId, tasks);
      this.save("announce.save", groupId, ANNOUNCEMENT_SETTING_KEY, tasks);
      return;
    }
    this.byGroup.delete(groupId);
    const repository = this.repository;
    if (repository) {
      this.queue?.enqueue("announce.save", () =>
        repository.remove(groupId, ANNOUNCEMENT_SETTING_KEY),
      );
    }
  }

  private save(
    label: string,
    groupId: string,
    key: string,
    data: readonly unknown[],
  ): void {
    const repository = this.repository;
    if (!repository) {
      return;
    }
    // 入队前就序列化：落库的是这一刻的快照，不受后续内存改动影响
    const value = JSON.stringify(data);
    this.queue?.enqueue(label, () => repository.save({ groupId, key, value }));
  }
}

function sortAnnouncements(
  tasks: readonly ScheduledAnnouncement[],
): ScheduledAnnouncement[] {
  return [...tasks].sort(
    (left, right) =>
      left.createdAt.localeCompare(right.createdAt) ||
      left.id.localeCompare(right.id),
  );
}
