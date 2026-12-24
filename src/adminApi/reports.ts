import type { MemberChange } from "../modules/join/memberChangeRepository.js";
import type { NotificationDelivery } from "../modules/notifications/notificationRepository.js";
import type { PunishmentRecord } from "../modules/sanctions/punishmentRepository.js";
import type {
  Activity,
  ActivityRegistration,
  ActivityWaitlistEntry,
} from "../modules/activity/activity.js";
import type { AdminApiEntityRef } from "./entityRef.js";

import {
  buildReportHandlers,
  type AdminApiReportHandlers,
  type ReportHandlersInput,
} from "./reportHandlers.js";

export type { AdminApiReportHandlers } from "./reportHandlers.js";
export { buildReportsCsv } from "./reportsCsv.js";

/**
 * 统计报表（E5，非 AI 那半）：只用已有记录做聚合，不为报表另外埋点。
 *
 * 口径（ADR-0059，成员进出见 ADR-0088）：
 * - **群活跃** = 每天的「群内事件」合计：入群审批动作（通过 / 拒绝 / 超时）+ 处罚记录 +
 *   活动报名 + 通知投递。它是**管理事件量**，不是发言量 —— 库里没有消息计数表，
 *   我们不为了报表去加一张只增不减的埋点表；
 * - **审核量** = 入群审批结果（审计里的 `approve_join_request` / `reject_join_request` /
 *   `expire_join_request`）；待处理数看 `/api/pending`，报表不重复统计；
 * - **活动报名** = 期间新增的报名记录（`ActivityRegistration.createdAt`）+ 当前候补数
 *   与活动状态；「报名数」与「期间新增」分开给，避免把历史报名算进本期；
 * - **通知投递** = `notification_deliveries` 行（入群申请推送；`sent` / `failed`），
 *   按天与按群聚合；
 * - **成员进出** = QQ 通知的进群与离群次数，不计入「群活跃」；
 * - **审核员处理** = 每个人处理的申请、申诉与处罚（ADR-0104，见 `reportHandlers.ts`）。
 *
 * 分桶按**本地日**（`YYYY-MM-DD`），范围含起点与今天；没有事件的那天也补 0 行，
 * 这样图表与 CSV 都不会断档。
 */

/** 允许的报表天数（查询参数会被夹到这个区间）。 */
export const REPORT_DAYS_MIN = 1;
export const REPORT_DAYS_MAX = 90;
export const REPORT_DAYS_DEFAULT = 7;
/** 活动明细最多给这么多条（按本期新增报名倒序）。 */
export const REPORT_ACTIVITY_LIMIT = 20;

export interface AdminApiReportDailyPoint {
  /** 本地日期 `YYYY-MM-DD`。 */
  date: string;
  /** 群活跃：当天群内事件合计。 */
  events: number;
  approvals: number;
  rejections: number;
  expired: number;
  punishments: number;
  registrations: number;
  deliveries: number;
  joined: number;
  left: number;
}

export interface AdminApiReportTotals {
  /** 群活跃（= 下面几项之和）。 */
  events: number;
  approvals: number;
  rejections: number;
  expired: number;
  punishments: number;
  registrations: number;
  /** 当前候补人数（不是期间新增）。 */
  waitlist: number;
  deliveries: number;
  deliveryFailed: number;
  joined: number;
  /** 离群次数，含机器人移出的。 */
  left: number;
  /** 其中机器人移出的次数。 */
  removed: number;
  /** 期间新建的活动数。 */
  newActivities: number;
  /** 当前处于「报名中」的活动数。 */
  openActivities: number;
}

export interface AdminApiReportGroupRow {
  groupId: string;
  group: AdminApiEntityRef;
  events: number;
  approvals: number;
  rejections: number;
  punishments: number;
  registrations: number;
  deliveries: number;
  joined: number;
  left: number;
}

export interface AdminApiReportActivityRow {
  code: string;
  title: string;
  status: string;
  /** 当前报名数（含本期之前报的）。 */
  registered: number;
  /** 本期新增报名数（报表的核心指标）。 */
  registeredInRange: number;
  /** 当前候补人数。 */
  waitlist: number;
  capacity?: number | undefined;
  /** 有上限且当前报名数 ≥ 上限。 */
  full: boolean;
  createdAt: string;
}

export interface AdminApiReportsView {
  range: { days: number; from: string; to: string };
  /** 选中的群；平台超管不传 `group`（全量报表）时缺省。 */
  group?: AdminApiEntityRef | undefined;
  /** 按群合计；本群报表只有一行，全量报表按事件数倒序（同分按群 ID）。 */
  groups: AdminApiReportGroupRow[];
  /** 每天一行，含 0 行。 */
  daily: AdminApiReportDailyPoint[];
  totals: AdminApiReportTotals;
  /** 活动明细（按本期新增报名倒序，最多 `REPORT_ACTIVITY_LIMIT` 条）。 */
  activities: AdminApiReportActivityRow[];
  /** 每个审核员处理了多少、平均多久。 */
  handlers: AdminApiReportHandlers;
}

/** 把天数夹到合法区间；非正整数一律回默认值。 */
export function normalizeReportDays(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) {
    return REPORT_DAYS_DEFAULT;
  }
  const days = Math.trunc(raw);
  if (days < REPORT_DAYS_MIN) {
    return REPORT_DAYS_MIN;
  }
  return Math.min(days, REPORT_DAYS_MAX);
}

export interface AdminApiReportsInput extends ReportHandlersInput {
  now: Date;
  days: number;
  /** 指定群 = 本群报表；`undefined` = 全量报表（调用方先判 240）。 */
  groupId?: string | undefined;
  memberChanges: readonly MemberChange[];
  punishments: readonly PunishmentRecord[];
  activities: readonly Activity[];
  registrations: readonly ActivityRegistration[];
  waitlist: readonly ActivityWaitlistEntry[];
  deliveries: readonly NotificationDelivery[];
  /** 展示层：群 / 人 → `AdminApiEntityRef`。 */
  entities: {
    group(groupId: string): AdminApiEntityRef;
    user(userId: string): AdminApiEntityRef;
  };
}

/** 各类事件的「一天一格」计数器。 */
interface Bucket {
  approvals: number;
  rejections: number;
  expired: number;
  punishments: number;
  registrations: number;
  deliveries: number;
  joined: number;
  left: number;
}

function emptyBucket(): Bucket {
  return {
    approvals: 0,
    rejections: 0,
    expired: 0,
    punishments: 0,
    registrations: 0,
    deliveries: 0,
    joined: 0,
    left: 0,
  };
}

function eventsOf(bucket: Bucket): number {
  return (
    bucket.approvals +
    bucket.rejections +
    bucket.expired +
    bucket.punishments +
    bucket.registrations +
    bucket.deliveries
  );
}

/** 本地日 `YYYY-MM-DD`（跨天按运行机器的本地时区算）。 */
export function localDateKey(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

const APPROVE_ACTIONS = new Set(["approve_join_request"]);
const REJECT_ACTIONS = new Set(["reject_join_request"]);
const EXPIRE_ACTIONS = new Set(["expire_join_request"]);

/** 本次报表的统计范围：时间窗 + 可选的单群过滤。 */
interface ReportWindow {
  days: number;
  from: Date;
  to: Date;
  inScope(groupId: string): boolean;
  inRange(at: Date): boolean;
}

/** 同一批事件的两层计数：按日期、按群。 */
interface ReportBuckets {
  daily: Map<string, Bucket>;
  perGroup: Map<string, Bucket>;
}

export function buildAdminApiReports(
  input: AdminApiReportsInput,
): AdminApiReportsView {
  const window = reportWindow(input);
  const buckets = collectBuckets(input, window);
  const daily = dailyPointsOf(buckets.daily);
  const groups = groupRowsOf(buckets.perGroup, input.entities);
  return {
    range: {
      days: window.days,
      from: window.from.toISOString(),
      to: window.to.toISOString(),
    },
    ...(input.groupId !== undefined
      ? { group: input.entities.group(input.groupId) }
      : {}),
    groups,
    daily,
    totals: totalsOf(input, window, groups, daily),
    activities: activityRowsOf(input, window),
    handlers: buildReportHandlers(
      input,
      (groupId, at) => window.inScope(groupId) && window.inRange(at),
    ),
  };
}

function reportWindow(input: AdminApiReportsInput): ReportWindow {
  const days = normalizeReportDays(input.days);
  const to = input.now;
  const from = startOfLocalDay(to);
  // 按日历退，不按 24 小时退：夏令时切换那天不是 24 小时
  from.setDate(from.getDate() - (days - 1));
  const scope = input.groupId;
  // 每条记录都要比一次，先换成数字：直接比 `Date` 慢好几倍
  const [fromMs, toMs] = [from.getTime(), to.getTime()];
  return {
    days,
    from,
    to,
    inScope: (groupId) => scope === undefined || groupId === scope,
    inRange: (at) => {
      const ms = at.getTime();
      return ms >= fromMs && ms <= toMs;
    },
  };
}

/** 逐类累加范围内的事件；没有事件的日期也先铺好 0 行。 */
function collectBuckets(
  input: AdminApiReportsInput,
  window: ReportWindow,
): ReportBuckets {
  const daily = new Map<string, Bucket>();
  for (let offset = 0; offset < window.days; offset += 1) {
    const day = new Date(window.from);
    day.setDate(day.getDate() + offset);
    daily.set(localDateKey(day), emptyBucket());
  }
  const dayOf = dayBucketFinder(daily);
  const perGroup = new Map<string, Bucket>();
  const add = (at: Date, groupId: string, field: keyof Bucket): void => {
    const day = dayOf(at);
    if (day) {
      day[field] += 1;
    }
    const group = perGroup.get(groupId) ?? emptyBucket();
    group[field] += 1;
    perGroup.set(groupId, group);
  };

  for (const record of input.audit) {
    if (!window.inScope(record.groupId) || !window.inRange(record.createdAt)) {
      continue;
    }
    if (APPROVE_ACTIONS.has(record.action)) {
      add(record.createdAt, record.groupId, "approvals");
    } else if (REJECT_ACTIONS.has(record.action)) {
      add(record.createdAt, record.groupId, "rejections");
    } else if (EXPIRE_ACTIONS.has(record.action)) {
      add(record.createdAt, record.groupId, "expired");
    }
  }
  for (const record of input.punishments) {
    if (window.inScope(record.groupId) && window.inRange(record.createdAt)) {
      add(record.createdAt, record.groupId, "punishments");
    }
  }
  for (const registration of input.registrations) {
    if (window.inScope(registration.groupId) && window.inRange(registration.createdAt)) {
      add(registration.createdAt, registration.groupId, "registrations");
    }
  }
  for (const delivery of input.deliveries) {
    if (window.inScope(delivery.groupId) && window.inRange(delivery.createdAt)) {
      add(delivery.createdAt, delivery.groupId, "deliveries");
    }
  }
  for (const change of input.memberChanges) {
    if (window.inScope(change.groupId) && window.inRange(change.at)) {
      add(change.at, change.groupId, change.kind === "join" ? "joined" : "left");
    }
  }
  return { daily, perGroup };
}

/** 记录大多按时间排，同一天的接着用上一条的格子，不必每条都拼一次日期。 */
function dayBucketFinder(
  daily: ReadonlyMap<string, Bucket>,
): (at: Date) => Bucket | undefined {
  let start = 0;
  let end = 0;
  let bucket: Bucket | undefined;
  return (at) => {
    const ms = at.getTime();
    if (ms < start || ms >= end) {
      const day = startOfLocalDay(at);
      start = day.getTime();
      end = day.setDate(day.getDate() + 1);
      bucket = daily.get(localDateKey(at));
    }
    return bucket;
  };
}

function dailyPointsOf(daily: Map<string, Bucket>): AdminApiReportDailyPoint[] {
  return [...daily.entries()]
    .map(([date, bucket]) => ({
      date,
      events: eventsOf(bucket),
      approvals: bucket.approvals,
      rejections: bucket.rejections,
      expired: bucket.expired,
      punishments: bucket.punishments,
      registrations: bucket.registrations,
      deliveries: bucket.deliveries,
      joined: bucket.joined,
      left: bucket.left,
    }))
    // 本地日期是 `YYYY-MM-DD`，字典序即时间序
    .sort((left, right) => left.date.localeCompare(right.date));
}

function groupRowsOf(
  perGroup: Map<string, Bucket>,
  entities: AdminApiReportsInput["entities"],
): AdminApiReportGroupRow[] {
  return [...perGroup.entries()]
    .map(([groupId, bucket]) => ({
      groupId,
      group: entities.group(groupId),
      events: eventsOf(bucket),
      approvals: bucket.approvals,
      rejections: bucket.rejections,
      punishments: bucket.punishments,
      registrations: bucket.registrations,
      deliveries: bucket.deliveries,
      joined: bucket.joined,
      left: bucket.left,
    }))
    .sort(
      (left, right) =>
        right.events - left.events || left.groupId.localeCompare(right.groupId),
    );
}

function totalsOf(
  input: AdminApiReportsInput,
  window: ReportWindow,
  groups: AdminApiReportGroupRow[],
  dailyPoints: AdminApiReportDailyPoint[],
): AdminApiReportTotals {
  const scopedActivities = new Set(
    input.activities
      .filter((activity) => window.inScope(activity.groupId))
      .map((activity) => activity.activityId),
  );
  return {
    events: groups.reduce((sum, row) => sum + row.events, 0),
    approvals: groups.reduce((sum, row) => sum + row.approvals, 0),
    rejections: groups.reduce((sum, row) => sum + row.rejections, 0),
    expired: dailyPoints.reduce((sum, point) => sum + point.expired, 0),
    punishments: groups.reduce((sum, row) => sum + row.punishments, 0),
    registrations: groups.reduce((sum, row) => sum + row.registrations, 0),
    waitlist: input.waitlist.filter((entry) =>
      scopedActivities.has(entry.activityId),
    ).length,
    deliveries: groups.reduce((sum, row) => sum + row.deliveries, 0),
    deliveryFailed: input.deliveries.filter(
      (delivery) =>
        window.inScope(delivery.groupId) &&
        window.inRange(delivery.createdAt) &&
        delivery.status === "failed",
    ).length,
    joined: groups.reduce((sum, row) => sum + row.joined, 0),
    left: groups.reduce((sum, row) => sum + row.left, 0),
    removed: input.memberChanges.filter(
      (change) =>
        change.kind === "removed" &&
        window.inScope(change.groupId) &&
        window.inRange(change.at),
    ).length,
    newActivities: input.activities.filter(
      (activity) => window.inScope(activity.groupId) && window.inRange(activity.createdAt),
    ).length,
    openActivities: input.activities.filter(
      (activity) => window.inScope(activity.groupId) && activity.status === "open",
    ).length,
  };
}

/** 活动排行：期间新增多的在前，没人报名的活动不列。 */
function activityRowsOf(
  input: AdminApiReportsInput,
  window: ReportWindow,
): AdminApiReportActivityRow[] {
  const registeredByActivity = new Map<string, number>();
  const registeredInRangeByActivity = new Map<string, number>();
  for (const registration of input.registrations) {
    if (!window.inScope(registration.groupId)) {
      continue;
    }
    registeredByActivity.set(
      registration.activityId,
      (registeredByActivity.get(registration.activityId) ?? 0) + 1,
    );
    if (window.inRange(registration.createdAt)) {
      registeredInRangeByActivity.set(
        registration.activityId,
        (registeredInRangeByActivity.get(registration.activityId) ?? 0) + 1,
      );
    }
  }
  const waitlistByActivity = new Map<string, number>();
  for (const entry of input.waitlist) {
    waitlistByActivity.set(
      entry.activityId,
      (waitlistByActivity.get(entry.activityId) ?? 0) + 1,
    );
  }
  return input.activities
    .filter((activity) => window.inScope(activity.groupId))
    .map((activity) => {
      const registered = registeredByActivity.get(activity.activityId) ?? 0;
      return {
        code: `#${activity.code}`,
        title: activity.title,
        status: activity.status,
        registered,
        registeredInRange:
          registeredInRangeByActivity.get(activity.activityId) ?? 0,
        waitlist: waitlistByActivity.get(activity.activityId) ?? 0,
        ...(activity.capacity !== undefined
          ? { capacity: activity.capacity }
          : {}),
        full: activity.capacity !== undefined && registered >= activity.capacity,
        createdAt: activity.createdAt.toISOString(),
      };
    })
    .filter((row) => row.registered > 0 || row.registeredInRange > 0)
    .sort(
      (left, right) =>
        right.registeredInRange - left.registeredInRange ||
        right.registered - left.registered ||
        left.code.localeCompare(right.code),
    )
    .slice(0, REPORT_ACTIVITY_LIMIT);
}
