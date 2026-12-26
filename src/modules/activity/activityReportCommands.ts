import { getLogger } from "../../kernel/logger.js";
import { formatError, viewButton, type CardResult } from "../../bot/commandKit.js";
import type { UserProfile } from "../profile/userProfiles.js";
import type { Activity } from "./activity.js";
import {
  withManagedActivity,
  type ActivityRequest,
  type EnabledContext,
} from "./activityAccess.js";
import {
  activityCardInput,
  activityCardService,
  manageCardOf,
} from "./activityCardCommands.js";
import { code as codeOf, type ActivityStatsLike } from "./activityCards.js";
import {
  activityNoticeCard,
  cardResult,
  mentionLines,
  renderResult,
} from "./activityReplies.js";

/** 报名数据的查看与导出：名单、统计图、CSV。都含个人资料，仅管理者可用。 */

const log = getLogger("admin-commands");

/** `/activity signups` 与 `cb:activity:signups`：名单卡；`full` 才带学号与学院。 */
export function signupsCard(
  ctx: EnabledContext,
  request: ActivityRequest,
  { page, full }: { page: number; full: boolean },
): CardResult {
  return withManagedActivity(
    ctx,
    request,
    "只有群管理员或活动发布者可以查看报名名单。",
    (activity) => {
      const card = activityCardService(ctx).signupsCard({
        ...activityCardInput(ctx, activity, request.userId),
        page,
        full,
      });
      const mention = mentionLines(ctx, request.replyGroupId, request.userId);
      return cardResult({
        ...card,
        markdown: [...mention, card.markdown].join("\n"),
      });
    },
  );
}

/** `cb:activity:stats:<短码>`：往活动群发统计图；任何一步不可用都降级为文字统计。 */
export async function sendStatsImage(
  ctx: EnabledContext,
  request: ActivityRequest,
): Promise<CardResult> {
  return withManagedActivity(
    ctx,
    request,
    "统计需要群管理员或活动发布者权限。",
    async (activity) => {
      const stats = ctx.helpers.statsService();
      return stats && (await deliverStatsImage(ctx, stats, activity))
        ? activityNoticeCard(ctx, request, "**结果**：已发送统计图片。")
        : textStatsCard(ctx, request, activity);
    },
  );
}

async function deliverStatsImage(
  ctx: EnabledContext,
  stats: ActivityStatsLike,
  activity: Activity,
): Promise<boolean> {
  const { activityId } = activity;
  try {
    const image = await stats.render(
      activity,
      ctx.activity.listRegistrations(activityId),
      registeredProfiles(ctx, activityId),
      ctx.activity.listWaitlist(activityId).length,
    );
    if (!image) {
      return false;
    }
    const sent = await stats.sendImageToGroup?.(
      activity.groupId,
      image,
      `activity-${activity.code}.png`,
    );
    if (!sent?.ok) {
      log.warn("activity stats image delivery unavailable", {
        activityId,
        detail: sent?.detail ?? "未装配发送通道",
      });
    }
    return sent?.ok ?? false;
  } catch (error) {
    log.warn("activity stats render failed", {
      activityId,
      error: formatError(error),
    });
    return false;
  }
}

/** 报名者的资料表：只带上确实有资料的人。 */
function registeredProfiles(
  ctx: EnabledContext,
  activityId: string,
): Map<string, UserProfile> | undefined {
  if (!ctx.userProfiles) {
    return undefined;
  }
  const profiles = new Map<string, UserProfile>();
  for (const { userId } of ctx.activity.listRegistrations(activityId)) {
    const profile = ctx.userProfiles.get(userId);
    if (profile) {
      profiles.set(userId, profile);
    }
  }
  return profiles;
}

function textStatsCard(
  ctx: EnabledContext,
  { userId, replyGroupId }: ActivityRequest,
  activity: Activity,
): CardResult {
  const code = codeOf(activity);
  const problem = ctx.helpers.statsService()?.problem;
  return renderResult({
    title: `活动统计 ${code}`,
    lines: [
      ...mentionLines(ctx, replyGroupId, userId),
      ...manageCardOf(ctx, activity, userId).markdown.split("\n"),
    ],
    rows: [[viewButton("manage", "返回管理", "activity", "manage", code)]],
    footer: [
      problem
        ? `统计图片不可用（${problem}），以上为文字统计。`
        : "统计图片不可用（服务未装配或字体缺失），以上为文字统计。",
    ],
  });
}

/** `cb:activity:export:<短码>`：CSV 只私信给操作者本人，这里只回执结果。 */
export async function exportSignups(
  ctx: EnabledContext,
  request: ActivityRequest,
): Promise<CardResult> {
  return withManagedActivity(
    ctx,
    request,
    "导出名单需要群管理员或活动发布者权限。",
    async (activity) => {
      const exporter = ctx.helpers.exportService();
      if (!exporter) {
        return activityNoticeCard(
          ctx,
          request,
          "**结果**：导出服务未装配，暂无法生成 CSV。可用「报名名单」查看并复制。",
        );
      }
      const { ok, text } = await exporter.exportCsv({
        activity,
        registrations: ctx.activity.listRegistrations(activity.activityId),
        waitlist: ctx.activity.listWaitlist(activity.activityId),
        answers: ctx.activity.answersOf(activity.activityId),
        operatorId: request.userId,
      });
      return activityNoticeCard(
        ctx,
        request,
        `**结果**：${ok ? text : `导出失败：${text}`}`,
      );
    },
  );
}
