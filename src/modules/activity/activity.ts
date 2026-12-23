import { randomUUID } from "node:crypto";

import { ActivityStatus } from "../../kernel/enums.js";
import { utcNow } from "../../kernel/models.js";
import type { WriteQueue } from "../../infra/db/writeQueue.js";
import { reserveGlobalCode } from "../identity/shortCodes.js";
import type { UserProfile } from "../profile/userProfiles.js";
import {
  ACTIVITY_CODE_LENGTH,
  MAX_CODE_ATTEMPTS,
  applyPatch,
  assertCapacity,
  log,
  requireTitle,
  type Activity,
  type ActivityAnswer,
  type ActivityEligibility,
  type ActivityRegistration,
  type ActivityWaitlistEntry,
  type CreateActivityInput,
  type RegisterActivityInput,
  type UpdateActivityInput,
} from "./activityCore.js";
import type { ActivityAnswerRepository } from "./activityAnswerRepository.js";
import type { ActivityDetailsRepository } from "./activityDetailsRepository.js";
import { checkEligibility } from "./activityEligibility.js";
import type { ActivityGroupRepository } from "./activityGroupRepository.js";
import {
  ActivityRegistrationDesk,
  isRegistrationClosed,
  type CancelOutcome,
  type JoinOutcome,
  type ReleaseOutcome,
  type WaitlistPromotion,
} from "./activityRegistration.js";
import type { ActivityRepository } from "./activityRepository.js";
import type { ActivitySettingsRepository } from "./activitySettingsRepository.js";
import { SignupDrafts } from "./activitySignupForm.js";
import { ActivityStore } from "./activityStore.js";
import type { ActivityWaitlistRepository } from "./activityWaitlistRepository.js";

export {
  ACTIVITY_CODE_LENGTH,
  ACTIVITY_SETTING_KEYS,
  ActivityRuleError,
  detailsOf,
} from "./activityCore.js";
export { studentYear } from "./activityEligibility.js";
export type {
  Activity,
  ActivityAnswer,
  ActivityDetails,
  ActivityEligibility,
  ActivityLink,
  ActivityQuestion,
  ActivityRegistration,
  ActivityRules,
  ActivityWaitlistEntry,
  CreateActivityInput,
  RegisterActivityInput,
  UpdateActivityInput,
  WaitlistPromotionMode,
} from "./activityCore.js";

/**
 * 活动服务：活动本身的创建 / 修改 / 状态 / 绑定群，以及报名的统一入口。
 *
 * - 活动归属一个群（`groupId`），可另外记一个展示用群号；
 * - 每个活动有随机 Base62 短码（`code`），用户用 `#A7K2Q9` 报名与管理；
 * - 数据存取在 `ActivityStore`，报名状态流转在 `ActivityRegistrationDesk`，
 *   资格校验在 `activityEligibility.ts`；其它模块只依赖这个类。
 */
export class ActivityService {
  /** 正在答附加问题、还没报上名的人。 */
  public readonly signupDrafts = new SignupDrafts();
  private readonly store: ActivityStore;
  private readonly desk: ActivityRegistrationDesk;
  private readonly generateCode: () => string;

  public constructor(
    repository?: ActivityRepository,
    queue?: WriteQueue,
    detailsRepository?: ActivityDetailsRepository,
    options: {
      generateCode?: () => string;
      waitlistRepository?: ActivityWaitlistRepository | undefined;
      settingsRepository?: ActivitySettingsRepository | undefined;
      groupRepository?: ActivityGroupRepository | undefined;
      answerRepository?: ActivityAnswerRepository | undefined;
    } = {},
  ) {
    this.store = new ActivityStore(
      {
        activities: repository,
        details: detailsRepository,
        waitlist: options.waitlistRepository,
        settings: options.settingsRepository,
        groups: options.groupRepository,
        answers: options.answerRepository,
      },
      queue,
    );
    this.desk = new ActivityRegistrationDesk(this.store);
    this.generateCode =
      options.generateCode ??
      // 走全局码池（与申请/处罚/申诉码不重码）
      (() => reserveGlobalCode(ACTIVITY_CODE_LENGTH));
  }

  public get persistent(): boolean {
    return this.store.persistent;
  }

  public load(): Promise<void> {
    this.signupDrafts.clear();
    return this.store.load();
  }

  public flush(): Promise<void> {
    return this.store.flush();
  }

  // ------------------------------------------------- 创建与查询

  public createActivity(input: CreateActivityInput): Activity {
    const title = requireTitle(input.title);
    assertCapacity(input.capacity);
    const activityId = input.activityId ?? randomUUID();
    if (this.store.has(activityId)) {
      throw new Error(`duplicate activity id: ${activityId}`);
    }
    const activity: Activity = {
      activityId,
      code: input.code ?? this.nextCode(),
      groupId: input.groupId,
      groupNumber: input.groupNumber?.trim() ?? "",
      title,
      createdBy: input.createdBy,
      description: input.description ?? "",
      links: [...(input.links ?? [])],
      ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
      allowColleges: [...(input.allowColleges ?? [])],
      denyColleges: [...(input.denyColleges ?? [])],
      allowYears: [...(input.allowYears ?? [])],
      denyYears: [...(input.denyYears ?? [])],
      status: ActivityStatus.Draft,
      mentionAll: input.mentionAll ?? false,
      notifyCreator: input.notifyCreator ?? false,
      waitlistPromotion: input.waitlistPromotion ?? "manual",
      heldSlots: 0,
      ...(input.closeAt !== undefined ? { closeAt: input.closeAt } : {}),
      createdAt: utcNow(),
    };
    this.store.save(activity);
    // 用户确认（§B4）：创建活动**自动绑定创建群**，省掉一次手动绑定。
    this.bindGroup(activityId, activity.groupId);
    return this.store.get(activityId);
  }

  /**
   * 复制成一个新草稿：带走内容、限制、附加问题、绑定群和各项开关。
   *
   * 时间（开始、截止、群提醒）属于上一次，不带；报名、候补和答案也不带。
   */
  public copyActivity(
    sourceId: string,
    input: { createdBy: string; title?: string | undefined },
  ): Activity {
    const source = this.store.get(sourceId);
    const groups = this.listBoundGroups(sourceId);
    const { activityId } = this.createActivity({
      groupId: source.groupId,
      groupNumber: source.groupNumber,
      title: input.title ?? source.title,
      createdBy: input.createdBy,
      description: source.description,
      links: source.links.map((link) => ({ ...link })),
      ...(source.capacity !== undefined ? { capacity: source.capacity } : {}),
      allowColleges: source.allowColleges,
      denyColleges: source.denyColleges,
      allowYears: source.allowYears,
      denyYears: source.denyYears,
      mentionAll: source.mentionAll,
      notifyCreator: source.notifyCreator,
      waitlistPromotion: source.waitlistPromotion,
    });
    for (const groupId of groups) {
      this.bindGroup(activityId, groupId);
    }
    // 新建时会自动绑定归属群；原活动解绑过它的，副本也不发到那里
    if (!groups.includes(source.groupId)) {
      this.unbindGroup(activityId, source.groupId);
    }
    return this.updateActivity(activityId, {
      ...(source.questions ? { questions: source.questions } : {}),
      ...(source.remindBeforeMinutes !== undefined
        ? { remindBeforeMinutes: source.remindBeforeMinutes }
        : {}),
    });
  }

  private nextCode(): string {
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      const code = this.generateCode();
      if (!this.findByCode(code)) {
        return code;
      }
    }
    throw new Error("活动短码生成失败：连续碰撞");
  }

  public getActivity(activityId: string): Activity {
    return this.store.get(activityId);
  }

  /** 按短码查找（接受 `#A7K2Q9` 或 `A7K2Q9`，大小写不敏感）。 */
  public findByCode(code: string): Activity | undefined {
    const wanted = code.trim().replace(/^#/u, "").toLowerCase();
    return wanted.length === 0
      ? undefined
      : this.store.find((activity) => activity.code.toLowerCase() === wanted);
  }

  public requireByCode(code: string): Activity {
    const activity = this.findByCode(code);
    if (!activity) {
      throw new Error(`活动不存在：${code}`);
    }
    return activity;
  }

  /** 归属于某个群的活动，按创建时间升序。 */
  public listActivities(groupId: string): Activity[] {
    return this.listAllActivities().filter(
      (activity) => activity.groupId === groupId,
    );
  }

  /** 全部活动（不分群，管理 API 的列表端点用），按创建时间升序。 */
  public listAllActivities(): Activity[] {
    return this.store
      .filter(() => true)
      .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime());
  }

  /** 设了定时提醒（`remindAt`）的活动；供 `ActivityReminderService` 轮询（C3）。 */
  public listActivitiesWithReminder(): Activity[] {
    return this.store.filter((activity) => activity.remindAt !== undefined);
  }

  /** 填了开始时间、又开了「开始前提醒」的活动；供 `ActivityStartReminderService` 轮询。 */
  public listActivitiesWithStartReminder(): Activity[] {
    return this.store.filter(
      (activity) =>
        activity.startAt !== undefined && activity.remindBeforeMinutes !== undefined,
    );
  }

  // ------------------------------------------------- 修改与状态

  public updateActivity(activityId: string, patch: UpdateActivityInput): Activity {
    this.store.save(applyPatch(this.store.get(activityId), patch));
    return this.store.get(activityId);
  }

  public openActivity(activityId: string): Activity {
    return this.setStatus(activityId, ActivityStatus.Open);
  }

  public closeActivity(activityId: string): Activity {
    return this.setStatus(activityId, ActivityStatus.Closed);
  }

  public cancelActivity(activityId: string): Activity {
    return this.setStatus(activityId, ActivityStatus.Cancelled);
  }

  private setStatus(activityId: string, status: ActivityStatus): Activity {
    this.store.save({ ...this.store.get(activityId), status });
    return this.store.get(activityId);
  }

  // ------------------------------------------------- 绑定群（§B4）

  /**
   * 绑定发布 / 广播目标群；重复绑定是幂等空操作（返回 `false`）。
   *
   * 活动必须先存在；`groupId` 为空字符串时抛错，避免写出脏绑定行。
   */
  public bindGroup(activityId: string, groupId: string): boolean {
    this.store.get(activityId);
    const trimmed = groupId.trim();
    if (trimmed.length === 0) {
      throw new Error("activity group id must not be empty");
    }
    const added = this.store.addGroup(activityId, trimmed);
    if (added) {
      log.info("activity group bound", { activityId, groupId: trimmed });
    }
    return added;
  }

  /** 解绑目标群；解绑不存在的绑定返回 `false`（归属群也可以被解绑）。 */
  public unbindGroup(activityId: string, groupId: string): boolean {
    const trimmed = groupId.trim();
    const removed = this.store.removeGroup(activityId, trimmed);
    if (removed) {
      log.info("activity group unbound", { activityId, groupId: trimmed });
    }
    return removed;
  }

  /**
   * 活动的发布 / 广播目标群（排序，保证发送顺序稳定）。
   *
   * 没有任何绑定行时回落到归属群：老活动不需要显式绑定。
   */
  public listBoundGroups(activityId: string): string[] {
    const { groupId } = this.store.get(activityId);
    const bound = this.store.boundGroupsOf(activityId);
    if (bound.length > 0) {
      return bound;
    }
    return groupId.length > 0 ? [groupId] : [];
  }

  /** 是否显式绑定过该群（不含归属群回落）。 */
  public isGroupBound(activityId: string, groupId: string): boolean {
    return this.store.boundGroupsOf(activityId).includes(groupId.trim());
  }

  // ------------------------------------------------- 报名（状态机见 activityRegistration.ts）

  /** 报名资格校验；不符合时抛 `ActivityRuleError`。 */
  public checkEligibility(
    activity: Activity,
    profile: UserProfile,
  ): ActivityEligibility {
    return checkEligibility(activity, profile);
  }

  /** 报名截止 / 状态判定（懒校验）。 */
  public isRegistrationClosed(activity: Activity, now: Date = utcNow()): boolean {
    return isRegistrationClosed(activity, now);
  }

  public register(input: RegisterActivityInput): ActivityRegistration {
    return this.desk.register(input);
  }

  /** 现在能不能报名（不看资格）；不能时抛 `ActivityRuleError`。 */
  public assertCanJoin(activity: Activity, userId: string): void {
    this.desk.assertCanJoin(activity, userId);
  }

  /** 附加问题的答案（人 → 答案），含候补。 */
  public answersOf(activityId: string): ReadonlyMap<string, readonly ActivityAnswer[]> {
    return this.store.answersOf(activityId);
  }

  /** 报名：名额没满 → 正式报名；满了 → 自动进候补（返回排位）。 */
  public joinActivity(input: RegisterActivityInput): JoinOutcome {
    return this.desk.join(input);
  }

  public listRegistrations(activityId: string): ActivityRegistration[] {
    return this.store.registrationsOf(activityId);
  }

  /** 正式报名人数（只要数字时用它，不必取整份名单）。 */
  public countRegistrations(activityId: string): number {
    return this.store.registrationCount(activityId);
  }

  public findRegistration(
    activityId: string,
    userId: string,
  ): ActivityRegistration | undefined {
    return this.store.findRegistration(activityId, userId);
  }

  public cancelRegistration(
    registrationId: string,
    userId: string,
  ): ActivityRegistration {
    return this.desk.cancel(registrationId, userId);
  }

  /** 取消报名；空位自动递补还是冻结由活动的 `waitlistPromotion` 决定。 */
  public cancelRegistrationWithPromotion(
    registrationId: string,
    userId: string,
  ): CancelOutcome {
    return this.desk.cancelWithPromotion(registrationId, userId);
  }

  public listWaitlist(activityId: string): ActivityWaitlistEntry[] {
    return this.store.waitlistOf(activityId);
  }

  public findWaitlistEntry(
    activityId: string,
    userId: string,
  ): ActivityWaitlistEntry | undefined {
    return this.store.findWaitlistEntry(activityId, userId);
  }

  /** 候补排位（1 起）；不在候补里返回 undefined。 */
  public waitlistPosition(activityId: string, userId: string): number | undefined {
    return this.desk.waitlistPosition(activityId, userId);
  }

  /** 当前冻结（待释放）的名额数。 */
  public heldSlots(activityId: string): number {
    return this.store.get(activityId).heldSlots;
  }

  /**
   * 管理员「释放名额」。返回 `released: "promoted"` 时候补者已转正（调用方应私信通知）；
   * 没有冻结名额时返回 undefined。
   */
  public releaseHeldSlot(activityId: string): ReleaseOutcome | undefined {
    return this.desk.release(activityId);
  }

  /** 释放全部冻结名额，返回被递补的候补者（调用方应逐个私信通知）。 */
  public releaseAllHeldSlots(activityId: string): ActivityWaitlistEntry[] {
    return this.desk.releaseAll(activityId);
  }

  /** 把候补第一位转成正式报名。 */
  public promoteNextWaitlist(activityId: string): WaitlistPromotion | undefined {
    return this.desk.promoteNext(activityId);
  }
}
