import { randomUUID } from "node:crypto";

import { ActivityStatus } from "../../kernel/enums.js";
import { utcNow } from "../../kernel/models.js";
import {
  ActivityRuleError,
  type Activity,
  type ActivityRegistration,
  type ActivityWaitlistEntry,
  type RegisterActivityInput,
} from "./activityCore.js";
import type { ActivityStore } from "./activityStore.js";

/** 候补转正的结果。 */
export interface WaitlistPromotion {
  promoted: ActivityWaitlistEntry;
  registration: ActivityRegistration;
}

export type JoinOutcome =
  | {
      status: "registered";
      registration: ActivityRegistration;
      /** 本次报名后是否刚好满员（含冻结名额）。 */
      becameFull: boolean;
      /** 当前已报名人数（含本次）。 */
      registered: number;
    }
  | { status: "waitlisted"; position: number; entry: ActivityWaitlistEntry };

export interface CancelOutcome extends Partial<WaitlistPromotion> {
  cancelled: ActivityRegistration;
  heldSlots: number;
}

export interface ReleaseOutcome extends Partial<WaitlistPromotion> {
  released: "promoted" | "opened";
  heldSlots: number;
}

/** 报名是否已关闭：未开放，或 `closeAt` 到期（懒校验，不依赖定时器）。 */
export function isRegistrationClosed(activity: Activity, now: Date): boolean {
  if (activity.status !== ActivityStatus.Open) {
    return true;
  }
  return activity.closeAt !== undefined && now.getTime() >= activity.closeAt.getTime();
}

/** 名额是否已被占满：已报名 + 冻结名额 ≥ 上限；不限名额时恒为 `false`。 */
export function isFull(activity: Activity, registered: number): boolean {
  return (
    activity.capacity !== undefined &&
    registered + activity.heldSlots >= activity.capacity
  );
}

/**
 * 报名状态机：一个人在一个活动里只会处于「未报名 / 已报名 / 候补」之一。
 *
 * ```text
 * 未报名 ──join（有空位）──▶ 已报名 ──cancel──▶ 未报名
 *    └────join（已满）───▶ 候补 ──promote──▶ 已报名
 * ```
 *
 * 有人取消后空位的去向由 `waitlistPromotion` 决定：`auto` 立刻递补候补第一位；
 * `manual` 把空位冻结（`heldSlots + 1`，仍算占用），等管理员 `release()`。
 *
 * 只管状态流转，不管文案、卡片与通知。
 */
export class ActivityRegistrationDesk {
  public constructor(private readonly store: ActivityStore) {}

  /** 直接登记一个正式报名；满员 / 未开放 / 重复报名都抛错。 */
  public register(input: RegisterActivityInput): ActivityRegistration {
    const activity = this.store.get(input.activityId);
    if (activity.status !== ActivityStatus.Open) {
      throw new ActivityRuleError(`活动未开放报名：${activity.title}`);
    }
    const current = this.store.registrationsOf(input.activityId);
    if (activity.capacity !== undefined && current.length >= activity.capacity) {
      throw new ActivityRuleError(`活动名额已满（${activity.capacity} 人）`);
    }
    if (current.some((registration) => registration.userId === input.userId)) {
      throw new ActivityRuleError("你已经报名过该活动了");
    }
    const registrationId = input.registrationId ?? randomUUID();
    if (this.store.getRegistration(registrationId)) {
      throw new Error(`duplicate registration id: ${registrationId}`);
    }
    const registration: ActivityRegistration = {
      registrationId,
      activityId: input.activityId,
      groupId: activity.groupId,
      userId: input.userId,
      displayName: input.displayName ?? "",
      note: input.note ?? "",
      createdAt: utcNow(),
    };
    this.store.addRegistration(registration);
    return { ...registration };
  }

  /** 报名：有空位 → 正式报名；满了 → 进候补（满员是正常分支，不是错误）。 */
  public join(input: RegisterActivityInput): JoinOutcome {
    const { activityId, userId } = input;
    const activity = this.store.get(activityId);
    this.assertCanJoin(activity, userId);
    if (input.answers !== undefined && input.answers.length > 0) {
      this.store.saveAnswers(activityId, userId, input.answers);
    }
    if (isFull(activity, this.store.registrationsOf(activityId).length)) {
      const entry: ActivityWaitlistEntry = {
        activityId,
        userId,
        displayName: input.displayName ?? "",
        note: input.note ?? "",
        createdAt: utcNow(),
      };
      this.store.addWaitlistEntry(entry);
      return {
        status: "waitlisted",
        position: this.waitlistPosition(activityId, userId) ?? 1,
        entry: { ...entry },
      };
    }
    const registration = this.register(input);
    const registered = this.store.registrationsOf(activityId).length;
    return {
      status: "registered",
      registration,
      registered,
      becameFull: isFull(activity, registered),
    };
  }

  /** 现在能不能报名；报名未开放、已截止、已经报过都抛 `ActivityRuleError`。 */
  public assertCanJoin(activity: Activity, userId: string): void {
    if (isRegistrationClosed(activity, utcNow())) {
      throw new ActivityRuleError(
        activity.status !== ActivityStatus.Open
          ? `活动未开放报名：${activity.title}`
          : `报名已截止：${activity.title}`,
      );
    }
    if (this.store.findRegistration(activity.activityId, userId)) {
      throw new ActivityRuleError("你已经报名过该活动了");
    }
    const position = this.waitlistPosition(activity.activityId, userId);
    if (position !== undefined) {
      throw new ActivityRuleError(`你已经在候补名单里（第 ${position} 位）`);
    }
  }

  /** 候补排位（1 起）；不在候补里返回 undefined。 */
  public waitlistPosition(activityId: string, userId: string): number | undefined {
    const index = this.store
      .waitlistOf(activityId)
      .findIndex((entry) => entry.userId === userId);
    return index >= 0 ? index + 1 : undefined;
  }

  /** 只取消报名，不处理空出来的名额。 */
  public cancel(registrationId: string, userId: string): ActivityRegistration {
    const registration = this.store.getRegistration(registrationId);
    if (!registration) {
      throw new Error(`registration not found: ${registrationId}`);
    }
    if (registration.userId !== userId) {
      throw new Error("cannot cancel another user's registration");
    }
    this.store.removeRegistration(registrationId);
    this.store.removeAnswers(registration.activityId, userId);
    return registration;
  }

  /** 取消报名，并按活动的递补方式处理空位（自动递补 / 冻结名额）。 */
  public cancelWithPromotion(registrationId: string, userId: string): CancelOutcome {
    const cancelled = this.cancel(registrationId, userId);
    const { activityId } = cancelled;
    const activity = this.store.get(activityId);
    // 不限名额的活动没有「空位」可冻结，否则以后设了上限会平白少几个名额
    if (activity.waitlistPromotion === "auto" || activity.capacity === undefined) {
      return { cancelled, heldSlots: 0, ...this.promoteNext(activityId) };
    }
    return {
      cancelled,
      heldSlots: this.store.setHeldSlots(activityId, activity.heldSlots + 1),
    };
  }

  /**
   * 释放一个冻结名额：优先给候补第一位，没有候补就放回公开池。
   *
   * 没有冻结名额时返回 undefined。
   */
  public release(activityId: string): ReleaseOutcome | undefined {
    const current = this.store.get(activityId).heldSlots;
    if (current <= 0) {
      return undefined;
    }
    const heldSlots = this.store.setHeldSlots(activityId, current - 1);
    const promotion = this.promoteNext(activityId);
    return promotion
      ? { released: "promoted", ...promotion, heldSlots }
      : { released: "opened", heldSlots };
  }

  /**
   * 释放**全部**冻结名额（改成自动递补时用）：依次给候补，剩下的放回公开池。
   *
   * 名额可能在冻结后被调小，所以每递补一位都重新判断是否已满。返回被递补的人。
   */
  public releaseAll(activityId: string): ActivityWaitlistEntry[] {
    const held = this.store.get(activityId).heldSlots;
    this.store.setHeldSlots(activityId, 0);
    const promoted: ActivityWaitlistEntry[] = [];
    while (
      promoted.length < held &&
      !isFull(
        this.store.get(activityId),
        this.store.registrationsOf(activityId).length,
      )
    ) {
      const promotion = this.promoteNext(activityId);
      if (!promotion) {
        break;
      }
      promoted.push(promotion.promoted);
    }
    return promoted;
  }

  /** 把候补第一位转成正式报名（沿用其加入候补的时间）。 */
  public promoteNext(activityId: string): WaitlistPromotion | undefined {
    const next = this.store.waitlistOf(activityId)[0];
    if (!next) {
      return undefined;
    }
    const { groupId } = this.store.get(activityId);
    this.store.removeWaitlistEntry(next.activityId, next.userId);
    const registration: ActivityRegistration = {
      registrationId: randomUUID(),
      activityId: next.activityId,
      groupId,
      userId: next.userId,
      displayName: next.displayName,
      note: next.note,
      createdAt: next.createdAt,
    };
    this.store.addRegistration(registration);
    return { promoted: next, registration: { ...registration } };
  }
}
