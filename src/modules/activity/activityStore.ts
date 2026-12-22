import { utcNow } from "../../kernel/models.js";
import { WriteQueue } from "../../infra/db/writeQueue.js";
import { seedGlobalCode } from "../identity/shortCodes.js";
import {
  applyDetails,
  applySettings,
  cloneActivity,
  detailsOf,
  settingEntries,
  waitlistKey,
  type Activity,
  type ActivityAnswer,
  type ActivityRegistration,
  type ActivityWaitlistEntry,
} from "./activityCore.js";
import type { ActivityAnswerRepository } from "./activityAnswerRepository.js";
import type { ActivityDetailsRepository } from "./activityDetailsRepository.js";
import type { ActivityGroupRepository } from "./activityGroupRepository.js";
import type { ActivityRepository } from "./activityRepository.js";
import type { ActivitySettingsRepository } from "./activitySettingsRepository.js";
import type { ActivityWaitlistRepository } from "./activityWaitlistRepository.js";

export interface ActivityRepositories {
  activities?: ActivityRepository | undefined;
  details?: ActivityDetailsRepository | undefined;
  waitlist?: ActivityWaitlistRepository | undefined;
  settings?: ActivitySettingsRepository | undefined;
  groups?: ActivityGroupRepository | undefined;
  answers?: ActivityAnswerRepository | undefined;
}

/**
 * 活动数据的内存态 + 写穿透持久化。
 *
 * 读路径同步走内存，写路径进 `WriteQueue` 顺序落库；这里只管「存取」，
 * 不做任何业务判断（报名规则见 `activityRegistration.ts`）。读出来的都是副本。
 */
export class ActivityStore {
  private readonly activities = new Map<string, Activity>();
  private readonly registrations = new Map<string, ActivityRegistration>();
  private readonly waitlist = new Map<string, ActivityWaitlistEntry>();
  /** 附加问题的答案（活动 → 人 → 答案），正式报名和候补共用。 */
  private readonly answers = new Map<string, Map<string, readonly ActivityAnswer[]>>();
  /** 按活动分桶的报名 / 候补（与上面两张表同步）：列名单、数人数时不用扫全部活动的记录。 */
  private readonly registrationsByActivity = new ActivityIndex<ActivityRegistration>();
  private readonly waitlistByActivity = new ActivityIndex<ActivityWaitlistEntry>();
  /**
   * 活动 → 绑定群集合（§B4）。
   *
   * `activities.groupId` 是**归属群**（创建地 / 权限依据），这里是**发布与广播的目标群**。
   */
  private readonly boundGroups = new Map<string, Set<string>>();
  private readonly queue: WriteQueue | undefined;

  public constructor(
    private readonly repositories: ActivityRepositories,
    queue?: WriteQueue,
  ) {
    this.queue = this.persistent ? (queue ?? new WriteQueue()) : undefined;
  }

  public get persistent(): boolean {
    return Object.values(this.repositories).some(
      (repository) => repository !== undefined,
    );
  }

  public async load(): Promise<void> {
    const { repositories } = this;
    const [activities, registrations, details, waitlist, settings, groups, answers] =
      await Promise.all([
        repositories.activities?.findActivities() ?? [],
        repositories.activities?.findRegistrations() ?? [],
        repositories.details?.findAll() ?? [],
        repositories.waitlist?.findAll() ?? [],
        repositories.settings?.findAll() ?? [],
        repositories.groups?.findAll() ?? [],
        repositories.answers?.findAll() ?? [],
      ]);
    this.activities.clear();
    this.registrations.clear();
    this.waitlist.clear();
    this.registrationsByActivity.clear();
    this.waitlistByActivity.clear();
    this.boundGroups.clear();
    this.answers.clear();

    for (const entry of answers) {
      this.rememberAnswers(entry.activityId, entry.userId, entry.answers);
    }
    for (const group of groups) {
      this.rememberGroup(group.activityId, group.groupId);
    }
    for (const activity of activities) {
      this.activities.set(activity.activityId, activity);
    }
    for (const detail of details) {
      const activity = this.activities.get(detail.activityId);
      if (activity) {
        this.activities.set(detail.activityId, applyDetails(activity, detail));
        // 重启后把已有活动短码灌回全局码池，避免新码与历史码跨类型重码
        seedGlobalCode(detail.code);
      }
    }
    for (const registration of registrations) {
      this.rememberRegistration(registration);
    }
    for (const entry of waitlist) {
      this.rememberWaitlistEntry(entry);
    }
    const buckets = new Map<string, Map<string, string>>();
    for (const { activityId, key, value } of settings) {
      const bucket = buckets.get(activityId) ?? new Map<string, string>();
      bucket.set(key, value);
      buckets.set(activityId, bucket);
    }
    for (const [activityId, bucket] of buckets) {
      const activity = this.activities.get(activityId);
      if (activity) {
        this.activities.set(activityId, applySettings(activity, bucket));
      }
    }
  }

  public async flush(): Promise<void> {
    await this.queue?.flush();
  }

  // ------------------------------------------------- 活动

  public has(activityId: string): boolean {
    return this.activities.has(activityId);
  }

  /** 取活动；不存在时抛错。 */
  public get(activityId: string): Activity {
    const activity = this.activities.get(activityId);
    if (!activity) {
      throw new Error(`activity not found: ${activityId}`);
    }
    return cloneActivity(activity);
  }

  public find(predicate: (activity: Activity) => boolean): Activity | undefined {
    for (const activity of this.activities.values()) {
      if (predicate(activity)) {
        return cloneActivity(activity);
      }
    }
    return undefined;
  }

  /** 符合条件的活动，保持载入 / 创建的先后顺序。 */
  public filter(predicate: (activity: Activity) => boolean): Activity[] {
    return [...this.activities.values()].filter(predicate).map(cloneActivity);
  }

  /** 整体保存：活动行 + 扩展字段 + 扩展设置。 */
  public save(activity: Activity): void {
    this.activities.set(activity.activityId, activity);
    const { activities, details } = this.repositories;
    if (activities) {
      this.queue?.enqueue("activity.save", () => activities.saveActivity(activity));
    }
    if (details) {
      const row = detailsOf(activity);
      this.queue?.enqueue("activity.details.save", () => details.save(row));
    }
    this.persistSettings(activity);
  }

  /** 写入冻结名额数：只动 `activity_settings`，不重写活动行。 */
  public setHeldSlots(activityId: string, value: number): number {
    const heldSlots = Math.max(0, Math.trunc(value));
    const updated: Activity = { ...this.get(activityId), heldSlots };
    this.activities.set(activityId, updated);
    this.persistSettings(updated);
    return heldSlots;
  }

  /** 扩展设置写进 `activity_settings` KV 表；没有值的键删行。 */
  private persistSettings(activity: Activity): void {
    const repository = this.repositories.settings;
    if (!repository) {
      return;
    }
    const { activityId } = activity;
    for (const [key, value] of settingEntries(activity)) {
      if (value === undefined) {
        this.queue?.enqueue(`activity.settings.${key}.clear`, () =>
          repository.remove(activityId, key),
        );
      } else {
        this.queue?.enqueue(`activity.settings.${key}`, () =>
          repository.save({ activityId, key, value }),
        );
      }
    }
  }

  // ------------------------------------------------- 绑定群

  /** 显式绑定的群（排序）；没有绑定行时为空数组。 */
  public boundGroupsOf(activityId: string): string[] {
    return [...(this.boundGroups.get(activityId) ?? [])].sort();
  }

  /** 新增绑定；已经绑定过返回 `false`。 */
  public addGroup(activityId: string, groupId: string): boolean {
    if (this.boundGroups.get(activityId)?.has(groupId)) {
      return false;
    }
    this.rememberGroup(activityId, groupId);
    const { groups } = this.repositories;
    if (groups) {
      this.queue?.enqueue("activity.group.save", () =>
        groups.save({ activityId, groupId, createdAt: utcNow() }),
      );
    }
    return true;
  }

  /** 删除绑定；本来就没有返回 `false`。 */
  public removeGroup(activityId: string, groupId: string): boolean {
    const bucket = this.boundGroups.get(activityId);
    if (!bucket?.delete(groupId)) {
      return false;
    }
    if (bucket.size === 0) {
      this.boundGroups.delete(activityId);
    }
    const { groups } = this.repositories;
    if (groups) {
      this.queue?.enqueue("activity.group.remove", () =>
        groups.remove(activityId, groupId),
      );
    }
    return true;
  }

  private rememberGroup(activityId: string, groupId: string): void {
    const trimmed = groupId.trim();
    if (trimmed.length === 0) {
      return;
    }
    const bucket = this.boundGroups.get(activityId) ?? new Set<string>();
    bucket.add(trimmed);
    this.boundGroups.set(activityId, bucket);
  }

  // ------------------------------------------------- 报名

  /** 活动的正式报名（按报名时间排序）。 */
  public registrationsOf(activityId: string): ActivityRegistration[] {
    return byCreatedAt(this.registrationsByActivity.of(activityId));
  }

  /** 正式报名人数。 */
  public registrationCount(activityId: string): number {
    return this.registrationsByActivity.count(activityId);
  }

  public getRegistration(registrationId: string): ActivityRegistration | undefined {
    const registration = this.registrations.get(registrationId);
    return registration ? { ...registration } : undefined;
  }

  public findRegistration(
    activityId: string,
    userId: string,
  ): ActivityRegistration | undefined {
    for (const item of this.registrationsByActivity.of(activityId)) {
      if (item.userId === userId) {
        return { ...item };
      }
    }
    return undefined;
  }

  public addRegistration(registration: ActivityRegistration): void {
    this.rememberRegistration(registration);
    const { activities } = this.repositories;
    if (activities) {
      this.queue?.enqueue("activity.registration.save", () =>
        activities.saveRegistration(registration),
      );
    }
  }

  public removeRegistration(registrationId: string): void {
    const registration = this.registrations.get(registrationId);
    if (registration) {
      this.registrations.delete(registrationId);
      this.registrationsByActivity.delete(registration.activityId, registrationId);
    }
    const { activities } = this.repositories;
    if (activities) {
      this.queue?.enqueue("activity.registration.delete", () =>
        activities.deleteRegistration(registrationId),
      );
    }
  }

  // ------------------------------------------------- 候补

  /** 活动的候补名单（按加入时间排序）。 */
  public waitlistOf(activityId: string): ActivityWaitlistEntry[] {
    return byCreatedAt(this.waitlistByActivity.of(activityId));
  }

  public findWaitlistEntry(
    activityId: string,
    userId: string,
  ): ActivityWaitlistEntry | undefined {
    const entry = this.waitlist.get(waitlistKey(activityId, userId));
    return entry ? { ...entry } : undefined;
  }

  public addWaitlistEntry(entry: ActivityWaitlistEntry): void {
    this.rememberWaitlistEntry(entry);
    const { waitlist } = this.repositories;
    if (waitlist) {
      this.queue?.enqueue("activity.waitlist.save", () => waitlist.save(entry));
    }
  }

  public removeWaitlistEntry(activityId: string, userId: string): void {
    const key = waitlistKey(activityId, userId);
    this.waitlist.delete(key);
    this.waitlistByActivity.delete(activityId, key);
    const { waitlist } = this.repositories;
    if (waitlist) {
      this.queue?.enqueue("activity.waitlist.delete", () =>
        waitlist.remove(activityId, userId),
      );
    }
  }

  // ------------------------------------------------- 附加问题的答案

  /** 活动里每个人的答案（人 → 答案）。 */
  public answersOf(activityId: string): ReadonlyMap<string, readonly ActivityAnswer[]> {
    return new Map(this.answers.get(activityId));
  }

  public saveAnswers(
    activityId: string,
    userId: string,
    answers: readonly ActivityAnswer[],
  ): void {
    this.rememberAnswers(activityId, userId, answers);
    const repository = this.repositories.answers;
    if (repository) {
      const entry = { activityId, userId, answers: [...answers] };
      this.queue?.enqueue("activity.answers.save", () => repository.save(entry));
    }
  }

  public removeAnswers(activityId: string, userId: string): void {
    if (!this.answers.get(activityId)?.delete(userId)) {
      return;
    }
    const repository = this.repositories.answers;
    if (repository) {
      this.queue?.enqueue("activity.answers.delete", () =>
        repository.remove(activityId, userId),
      );
    }
  }

  private rememberAnswers(
    activityId: string,
    userId: string,
    answers: readonly ActivityAnswer[],
  ): void {
    const bucket = this.answers.get(activityId) ?? new Map();
    bucket.set(userId, answers);
    this.answers.set(activityId, bucket);
  }

  private rememberRegistration(registration: ActivityRegistration): void {
    const { registrationId, activityId } = registration;
    this.registrations.set(registrationId, registration);
    this.registrationsByActivity.set(activityId, registrationId, registration);
  }

  private rememberWaitlistEntry(entry: ActivityWaitlistEntry): void {
    const key = waitlistKey(entry.activityId, entry.userId);
    this.waitlist.set(key, entry);
    this.waitlistByActivity.set(entry.activityId, key, entry);
  }
}

/** 活动 → 该活动的记录（桶内保持写入顺序；空桶不留）。 */
class ActivityIndex<T> {
  private readonly buckets = new Map<string, Map<string, T>>();

  public of(activityId: string): Iterable<T> {
    return this.buckets.get(activityId)?.values() ?? [];
  }

  public count(activityId: string): number {
    return this.buckets.get(activityId)?.size ?? 0;
  }

  public set(activityId: string, key: string, item: T): void {
    const bucket = this.buckets.get(activityId);
    if (bucket) {
      bucket.set(key, item);
      return;
    }
    this.buckets.set(activityId, new Map([[key, item]]));
  }

  public delete(activityId: string, key: string): void {
    const bucket = this.buckets.get(activityId);
    if (bucket?.delete(key) && bucket.size === 0) {
      this.buckets.delete(activityId);
    }
  }

  public clear(): void {
    this.buckets.clear();
  }
}

function byCreatedAt<T extends { createdAt: Date }>(items: Iterable<T>): T[] {
  return [...items]
    .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
    .map((item) => ({ ...item }));
}
