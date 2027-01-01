import { ActivityStatus } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import { escapeCardText, renderCard } from "../../bot/cardTemplate.js";
import { formatError, viewButton, type CardResult } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { Activity } from "./activity.js";
import {
  isEnabled,
  withManagedActivity,
  type ActivityRequest,
  type EnabledContext,
} from "./activityAccess.js";
import { activityMemberCard } from "./activityCardCommands.js";
import { code as codeOf } from "./activityCards.js";
import { activityDeniedCard, renderResult } from "./activityReplies.js";
import type { ActivityContext } from "./context.js";

/**
 * 活动分享链接（ADR-0106）：对方打开后加机器人为好友，机器人私信活动卡。
 *
 * 链接里只带活动短码。它会原样出现在网址里、谁都能改，所以只用来找活动，不代表任何权限。
 */

const log = getLogger("activity-share");

const TAG_PREFIX = "activity-";
const TAG_PATTERN = /^activity-([0-9A-Za-z]{4,16})$/u;

/** 「加好友」事件：官方文档写 `FRIEND_ADD`，真机见过 `C2C_FRIEND_ADD`。 */
const FRIEND_ADD_EVENTS = new Set(["FRIEND_ADD", "C2C_FRIEND_ADD"]);

export function isFriendAddEvent(eventType: string): boolean {
  return FRIEND_ADD_EVENTS.has(eventType);
}

/** 向 QQ 要一条带活动短码的加好友链接；失败抛错。 */
export function createActivityShareLink(
  links: NonNullable<ActivityContext["shareLinks"]>,
  activity: Activity,
): Promise<string> {
  return links.createShareLink(`${TAG_PREFIX}${activity.code}`);
}

/** 从加好友事件里取活动短码；不是从活动链接来的返回 `undefined`。 */
export function sharedActivityCode(eventType: string, payload: unknown): string | undefined {
  if (!isFriendAddEvent(eventType) || typeof payload !== "object" || payload === null) {
    return undefined;
  }
  const { scene_param: param } = payload as Record<string, unknown>;
  return typeof param === "string" ? TAG_PATTERN.exec(param.trim())?.[1] : undefined;
}

/** 从活动链接加了好友的人：私信活动卡。返回 `false` = 没有这个活动，按普通加好友处理。 */
export async function sendSharedActivity(
  ctx: ActivityContext,
  code: string,
  userId: string,
): Promise<boolean> {
  const activity = isEnabled(ctx) ? ctx.activity.findByCode(code) : undefined;
  const sender = ctx.helpers.cardSender();
  if (!isEnabled(ctx) || !activity || !sender) {
    return false;
  }
  const { ok, detail } = await sender.sendToUser(userId, sharedCard(ctx, activity, userId));
  log.info("shared activity card handled", {
    activityId: activity.activityId,
    ok,
    ...(ok ? {} : { error: detail }),
  });
  return true;
}

function sharedCard(ctx: EnabledContext, activity: Activity, userId: string): RichMessage {
  if (activity.status === ActivityStatus.Open) {
    return activityMemberCard(ctx, activity, userId);
  }
  // 草稿的标题和内容还没公开，不写出来
  if (activity.status === ActivityStatus.Draft) {
    return renderCard({
      title: "活动尚未开放报名",
      lines: [`开放后，私信机器人发送 /activity ${codeOf(activity)} 即可报名。`],
    });
  }
  return renderCard({
    title: activity.title,
    lines: [
      activity.status === ActivityStatus.Cancelled ? "该活动已取消。" : "该活动已停止报名。",
    ],
  });
}

/** `/activity share <#短码>`：把分享链接回给管理者。 */
export function shareActivity(
  ctx: EnabledContext,
  request: ActivityRequest,
): Promise<CardResult> | CardResult {
  return withManagedActivity(
    ctx,
    request,
    "生成分享链接需要群管理员或活动发布者权限。",
    async (activity): Promise<CardResult> => {
      if (activity.status === ActivityStatus.Cancelled) {
        return activityDeniedCard("活动已取消，不能再分享。");
      }
      const code = codeOf(activity);
      if (!ctx.shareLinks) {
        return shareNotice("分享链接功能未启用。");
      }
      let url: string;
      try {
        url = await createActivityShareLink(ctx.shareLinks, activity);
      } catch (error) {
        log.warn("activity share link failed", {
          activityId: activity.activityId,
          error: formatError(error),
        });
        return shareNotice(`QQ 未返回链接：${escapeCardText(formatError(error))}`);
      }
      return renderResult({
        title: `活动分享 ${code}`,
        lines: [
          `**活动**：${escapeCardText(activity.title)}`,
          `**链接**：[打开分享链接](${url})`,
          "",
          url,
          "",
          "打开链接并添加机器人为好友后，会收到活动卡片，非群成员也可报名。",
          `已是机器人好友的用户可能无法收到，可私信机器人发送 /activity ${code}。`,
          ...(activity.status === ActivityStatus.Open
            ? []
            : ["活动当前未开放报名，建议开放后再分享。"]),
        ],
        rows: [[viewButton("manage", "管理活动", "activity", "manage", code)]],
        footer: ["如需二维码，请在管理后台「活动」页点击该活动的「分享和二维码」。"],
      });
    },
  );
}

function shareNotice(line: string): CardResult {
  return renderResult({ title: "活动分享", lines: [line] }, false);
}
