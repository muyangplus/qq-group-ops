import { ActivityStatus } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import { utcNow } from "../../kernel/models.js";
import {
  parseStoredQuestions,
  type ActivityAnswer,
  type ActivityQuestion,
} from "./activitySignupForm.js";
import type { ActivityWaitlistEntry } from "./activityWaitlistRepository.js";

/**
 * 活动的类型、常量与纯函数（公开名字由 activity.ts 再导出）。
 */

export type { ActivityAnswer, ActivityQuestion, ActivityWaitlistEntry };

export const log = getLogger("activity");

export const ACTIVITY_CODE_LENGTH = 6;
export const MAX_CODE_ATTEMPTS = 20;

export interface ActivityLink {
  label: string;
  url: string;
}

export interface ActivityRules {
  allowColleges: string[];
  denyColleges: string[];
  allowYears: string[];
  denyYears: string[];
}

/** 候补递补方式：`auto` = 有人取消就自动递补第一位；`manual` = 等管理员手动释放名额。 */
export type WaitlistPromotionMode = "auto" | "manual";

export interface Activity {
  activityId: string;
  /** 6 位随机短码（展示为 `#A7K2Q9`）。 */
  code: string;
  groupId: string;
  /** 展示用群号（可选，便于在卡片里写明活动群）。 */
  groupNumber: string;
  title: string;
  createdBy: string;
  description: string;
  links: ActivityLink[];
  capacity?: number;
  allowColleges: string[];
  denyColleges: string[];
  allowYears: string[];
  denyYears: string[];
  status: ActivityStatus;
  /** 开放报名时是否额外发一条 @全体成员 提醒（默认关）。 */
  mentionAll: boolean;
  /** 有人报名时是否私信通知活动发起人（默认关，避免群里刷屏）。 */
  notifyCreator: boolean;
  /** 候补递补方式：自动递补 / 管理员手动释放名额（**默认手动**）。 */
  waitlistPromotion: WaitlistPromotionMode;
  /**
   * 手动模式下「已取消但还没释放」的名额数（冻结名额）。
   *
   * 报名占用 = 已报名人数 + 冻结名额；管理员点「释放名额」才会把它转成
   * 「递补候补第一位」或「放回公开池」。自动递补模式恒为 0。
   */
  heldSlots: number;
  /** 报名截止时间；到期后**懒校验**拒绝报名（不再单独跑定时器）。 */
  closeAt?: Date;
  /** 定时提醒时间：到点后由 `ActivityReminderService` 在所有绑定群广播一次报名提醒。 */
  remindAt?: Date;
  /** 活动开始时间；缺省 = 没填。 */
  startAt?: Date;
  /** `startAt` 最近一次改动的时间：改过时间后，之前发过的开始提醒不算数，要按新时间再发。 */
  startAtSetAt?: Date;
  /** 开始前多少分钟私信已报名的人；缺省 = 不提醒。 */
  remindBeforeMinutes?: number;
  /** 报名时要填的附加问题；缺省 = 没有。 */
  questions?: readonly ActivityQuestion[];
  createdAt: Date;
}

export interface ActivityDetails {
  activityId: string;
  code: string;
  groupNumber: string;
  links: ActivityLink[];
  rules: ActivityRules;
}

export interface ActivityRegistration {
  registrationId: string;
  activityId: string;
  groupId: string;
  userId: string;
  displayName: string;
  note: string;
  createdAt: Date;
}

export interface CreateActivityInput {
  groupId: string;
  title: string;
  createdBy: string;
  description?: string;
  capacity?: number;
  activityId?: string;
  code?: string;
  groupNumber?: string;
  links?: ActivityLink[];
  allowColleges?: string[];
  denyColleges?: string[];
  allowYears?: string[];
  denyYears?: string[];
  mentionAll?: boolean;
  notifyCreator?: boolean;
  waitlistPromotion?: WaitlistPromotionMode;
  closeAt?: Date;
}

export interface UpdateActivityInput {
  title?: string;
  description?: string;
  capacity?: number | undefined;
  groupNumber?: string;
  links?: ActivityLink[];
  allowColleges?: string[];
  denyColleges?: string[];
  allowYears?: string[];
  denyYears?: string[];
  mentionAll?: boolean;
  notifyCreator?: boolean;
  waitlistPromotion?: WaitlistPromotionMode;
  closeAt?: Date | undefined;
  remindAt?: Date | undefined;
  startAt?: Date | undefined;
  remindBeforeMinutes?: number | undefined;
  questions?: readonly ActivityQuestion[] | undefined;
}

export interface RegisterActivityInput {
  activityId: string;
  userId: string;
  displayName?: string;
  note?: string;
  /** 附加问题的答案（已校验）。 */
  answers?: readonly ActivityAnswer[];
  registrationId?: string;
}

export class ActivityRuleError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "ActivityRuleError";
  }
}

export interface ActivityEligibility {
  studentId: string;
  className: string;
  college: string;
  year: string;
}

export function detailsOf(activity: Activity): ActivityDetails {
  return {
    activityId: activity.activityId,
    code: activity.code,
    groupNumber: activity.groupNumber,
    links: activity.links.map((link) => ({ ...link })),
    rules: {
      allowColleges: [...activity.allowColleges],
      denyColleges: [...activity.denyColleges],
      allowYears: [...activity.allowYears],
      denyYears: [...activity.denyYears],
    },
  };
}

export function applyDetails(activity: Activity, details: ActivityDetails): Activity {
  return {
    ...activity,
    code: details.code,
    groupNumber: details.groupNumber,
    links: details.links.map((link) => ({ ...link })),
    allowColleges: [...details.rules.allowColleges],
    denyColleges: [...details.rules.denyColleges],
    allowYears: [...details.rules.allowYears],
    denyYears: [...details.rules.denyYears],
  };
}

export function cloneActivity(activity: Activity): Activity {
  return {
    ...activity,
    links: activity.links.map((link) => ({ ...link })),
    allowColleges: [...activity.allowColleges],
    denyColleges: [...activity.denyColleges],
    allowYears: [...activity.allowYears],
    denyYears: [...activity.denyYears],
    ...(activity.closeAt !== undefined ? { closeAt: new Date(activity.closeAt) } : {}),
    ...(activity.remindAt !== undefined ? { remindAt: new Date(activity.remindAt) } : {}),
    ...(activity.startAt !== undefined ? { startAt: new Date(activity.startAt) } : {}),
  };
}

/** 候补名单的内存键：`activityId\0userId`。 */
export function waitlistKey(activityId: string, userId: string): string {
  return `${activityId}\u0000${userId}`;
}

/** 活动扩展设置（KV）的键名。 */
export const ACTIVITY_SETTING_KEYS = {
  mentionAll: "mentionAll",
  notifyCreator: "notifyCreator",
  closeAt: "closeAt",
  waitlistPromotion: "waitlistPromotion",
  heldSlots: "heldSlots",
  remindAt: "remindAt",
  startAt: "startAt",
  startAtSetAt: "startAtSetAt",
  remindBeforeMinutes: "remindBeforeMinutes",
  questions: "questions",
} as const;

/** 把 KV 设置应用到活动对象上（缺省值：不 @全体、不通知、无截止、无提醒、**手动释放名额**）。 */
export function applySettings(activity: Activity, bucket: ReadonlyMap<string, string>): Activity {
  const mentionAll = bucket.get(ACTIVITY_SETTING_KEYS.mentionAll);
  const notifyCreator = bucket.get(ACTIVITY_SETTING_KEYS.notifyCreator);
  const closeAt = bucket.get(ACTIVITY_SETTING_KEYS.closeAt);
  const promotion = bucket.get(ACTIVITY_SETTING_KEYS.waitlistPromotion);
  const heldSlots = Number.parseInt(bucket.get(ACTIVITY_SETTING_KEYS.heldSlots) ?? "", 10);
  const remindAt = bucket.get(ACTIVITY_SETTING_KEYS.remindAt);
  const questions = parseStoredQuestions(bucket.get(ACTIVITY_SETTING_KEYS.questions) ?? "");
  const parsedCloseAt = closeAt ? new Date(closeAt) : undefined;
  const startAt = storedDate(bucket.get(ACTIVITY_SETTING_KEYS.startAt));
  const startAtSetAt = storedDate(bucket.get(ACTIVITY_SETTING_KEYS.startAtSetAt));
  const remindBefore = Number.parseInt(
    bucket.get(ACTIVITY_SETTING_KEYS.remindBeforeMinutes) ?? "",
    10,
  );
  const parsedRemindAt = remindAt ? new Date(remindAt) : undefined;
  return {
    ...activity,
    mentionAll: mentionAll === undefined ? activity.mentionAll : mentionAll === "true",
    notifyCreator:
      notifyCreator === undefined ? activity.notifyCreator : notifyCreator === "true",
    waitlistPromotion:
      promotion === "auto" || promotion === "manual"
        ? promotion
        : activity.waitlistPromotion,
    heldSlots: Number.isFinite(heldSlots) && heldSlots > 0 ? heldSlots : 0,
    ...(parsedCloseAt && !Number.isNaN(parsedCloseAt.getTime())
      ? { closeAt: parsedCloseAt }
      : activity.closeAt !== undefined
        ? { closeAt: activity.closeAt }
        : {}),
    ...(parsedRemindAt && !Number.isNaN(parsedRemindAt.getTime())
      ? { remindAt: parsedRemindAt }
      : activity.remindAt !== undefined
        ? { remindAt: activity.remindAt }
        : {}),
    ...(startAt !== undefined ? { startAt } : {}),
    ...(startAtSetAt !== undefined ? { startAtSetAt } : {}),
    ...(remindBefore > 0 ? { remindBeforeMinutes: remindBefore } : {}),
    ...(questions.length > 0 ? { questions } : {}),
  };
}

function storedDate(raw: string | undefined): Date | undefined {
  const date = raw ? new Date(raw) : undefined;
  return date && !Number.isNaN(date.getTime()) ? date : undefined;
}

/**
 * 活动扩展设置的 KV 行（写库顺序即此顺序）；值为 `undefined` 表示删掉该行。
 */
export function settingEntries(
  activity: Activity,
): [key: string, value: string | undefined][] {
  return [
    [ACTIVITY_SETTING_KEYS.mentionAll, String(activity.mentionAll)],
    [ACTIVITY_SETTING_KEYS.notifyCreator, String(activity.notifyCreator)],
    [ACTIVITY_SETTING_KEYS.waitlistPromotion, activity.waitlistPromotion],
    [ACTIVITY_SETTING_KEYS.closeAt, activity.closeAt?.toISOString()],
    [
      ACTIVITY_SETTING_KEYS.heldSlots,
      activity.heldSlots > 0 ? String(activity.heldSlots) : undefined,
    ],
    [ACTIVITY_SETTING_KEYS.remindAt, activity.remindAt?.toISOString()],
    [ACTIVITY_SETTING_KEYS.startAt, activity.startAt?.toISOString()],
    [ACTIVITY_SETTING_KEYS.startAtSetAt, activity.startAtSetAt?.toISOString()],
    [
      ACTIVITY_SETTING_KEYS.remindBeforeMinutes,
      activity.remindBeforeMinutes?.toString(),
    ],
    [
      ACTIVITY_SETTING_KEYS.questions,
      activity.questions?.length ? JSON.stringify(activity.questions) : undefined,
    ],
  ];
}

/** 学院 / 年级限制的种类与名单方向（白名单 / 黑名单）。 */
export type RuleKind = "college" | "year";
export type RuleMode = "allow" | "deny";

const RULE_FIELDS = {
  college: { allow: "allowColleges", deny: "denyColleges" },
  year: { allow: "allowYears", deny: "denyYears" },
} as const;

/** 某类限制对应的活动字段名。 */
export function ruleField(
  kind: RuleKind,
  mode: RuleMode,
): "allowColleges" | "denyColleges" | "allowYears" | "denyYears" {
  return RULE_FIELDS[kind][mode];
}

/** 标题去空白；空标题抛错。 */
export function requireTitle(raw: string): string {
  const title = raw.trim();
  if (title.length === 0) {
    throw new Error("activity title must not be empty");
  }
  return title;
}

/** 名额必须为正数；`undefined` = 不限。 */
export function assertCapacity(capacity: number | undefined): void {
  if (capacity !== undefined && capacity <= 0) {
    throw new Error("activity capacity must be positive");
  }
}

/** 套用修改，返回新的活动对象；值不合法时抛错。 */
export function applyPatch(activity: Activity, patch: UpdateActivityInput): Activity {
  const next = cloneActivity(activity);
  if (patch.title !== undefined) {
    next.title = requireTitle(patch.title);
  }
  if (patch.description !== undefined) {
    next.description = patch.description.trim();
  }
  if (patch.groupNumber !== undefined) {
    next.groupNumber = patch.groupNumber.trim();
  }
  if (patch.links !== undefined) {
    next.links = [...patch.links];
  }
  for (const field of ["allowColleges", "denyColleges", "allowYears", "denyYears"] as const) {
    const values = patch[field];
    if (values !== undefined) {
      next[field] = normalizeList(values);
    }
  }
  next.mentionAll = patch.mentionAll ?? next.mentionAll;
  next.notifyCreator = patch.notifyCreator ?? next.notifyCreator;
  next.waitlistPromotion = patch.waitlistPromotion ?? next.waitlistPromotion;
  // 下面几项可以被清掉：键存在且值为 `undefined` = 清除（名额 = 不限），键不存在 = 不改
  if ("capacity" in patch) {
    assertCapacity(patch.capacity);
    assignOrClear(next, "capacity", patch.capacity);
  }
  if ("closeAt" in patch) {
    assignOrClear(next, "closeAt", patch.closeAt);
  }
  if ("remindAt" in patch) {
    assignOrClear(next, "remindAt", patch.remindAt);
  }
  if ("startAt" in patch) {
    if (patch.startAt?.getTime() !== next.startAt?.getTime()) {
      next.startAtSetAt = utcNow();
    }
    assignOrClear(next, "startAt", patch.startAt);
  }
  if ("remindBeforeMinutes" in patch) {
    assignOrClear(next, "remindBeforeMinutes", patch.remindBeforeMinutes);
  }
  if ("questions" in patch) {
    assignOrClear(next, "questions", patch.questions);
  }
  return next;
}

type ClearableField =
  | "capacity"
  | "closeAt"
  | "remindAt"
  | "startAt"
  | "remindBeforeMinutes"
  | "questions";

function assignOrClear<K extends ClearableField>(
  activity: Activity,
  key: K,
  value: Activity[K] | undefined,
): void {
  if (value === undefined) {
    delete activity[key];
  } else {
    activity[key] = value;
  }
}

function normalizeList(values: readonly string[]): string[] {
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed.length > 0 && !result.includes(trimmed)) {
      result.push(trimmed);
    }
  }
  return result;
}
