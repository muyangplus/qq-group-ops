import { PermissionLevel } from "../../kernel/enums.js";
import type { CardResult } from "../../bot/commandKit.js";
import type { Activity, ActivityService } from "./activity.js";
import { activityDeniedCard, activityNotFoundCard } from "./activityReplies.js";
import type { ActivityContext } from "./context.js";

/**
 * 指令 / 回调的统一入口检查：模块是否启用、活动是否存在、操作人能不能管理它。
 *
 * 按钮不可信，所以回调与手输指令走同一套检查。
 */

/** 活动服务已装配的上下文；各处理函数只接受它，不必再判空。 */
export type EnabledContext = ActivityContext & { readonly activity: ActivityService };

export function isEnabled(ctx: ActivityContext): ctx is EnabledContext {
  return ctx.activity !== undefined;
}

/** 活动创建者，或归属群的群管理员及以上。 */
export function canManageActivity(
  ctx: ActivityContext,
  userId: string,
  activity: Activity,
): boolean {
  return (
    activity.createdBy === userId ||
    ctx.permissions.meetsInGroup(
      userId,
      activity.groupId,
      PermissionLevel.GroupAdmin,
    )
  );
}

/** 一次针对某个活动的操作。 */
export interface ActivityRequest {
  userId: string;
  /** 用户给出的活动短码（指令参数或回调参数），可能缺失或无效。 */
  code: string | undefined;
  /** 用户操作所在的群；私聊为 undefined，决定反馈要不要 @ 操作人。 */
  replyGroupId?: string | undefined;
}

/** 活动存在才执行，否则回「活动不存在」卡。 */
export function withActivity<T>(
  ctx: EnabledContext,
  code: string | undefined,
  run: (activity: Activity) => T,
): T | CardResult {
  const activity = ctx.activity.findByCode(code ?? "");
  return activity ? run(activity) : activityNotFoundCard(code);
}

/** 活动存在且操作人有管理权才执行；`denied` 是没有权限时的说明。 */
export function withManagedActivity<T>(
  ctx: EnabledContext,
  request: ActivityRequest,
  denied: string,
  run: (activity: Activity) => T,
): T | CardResult {
  return withActivity(ctx, request.code, (activity) =>
    canManageActivity(ctx, request.userId, activity)
      ? run(activity)
      : activityDeniedCard(denied),
  );
}
