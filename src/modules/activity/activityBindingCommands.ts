import { getLogger } from "../../kernel/logger.js";
import { actionButton, viewButton, type CardResult } from "../../bot/commandKit.js";
import type { Activity } from "./activity.js";
import {
  withManagedActivity,
  type ActivityRequest,
  type EnabledContext,
} from "./activityAccess.js";
import { activityCardService } from "./activityCardCommands.js";
import { code as codeOf } from "./activityCards.js";
import { activityDeniedCard, cardResult, renderResult } from "./activityReplies.js";

/** 绑定群管理：发布与满员广播的目标群。 */

const log = getLogger("admin-commands");

const MANAGE_DENIED = "管理绑定群需要群管理员或活动发布者权限。";

/** `cb:activity:bindings:<短码>[:<页码>]`：绑定群子卡。 */
export function bindingsCard(
  ctx: EnabledContext,
  request: ActivityRequest,
  page: number,
): CardResult {
  return withManagedActivity(ctx, request, MANAGE_DENIED, (activity) =>
    cardResult(bindGroupsCardOf(ctx, activity, page)),
  );
}

/** `cb:activity:bind:<短码>`：绑定需要自由文本 → 回一张预填指令的卡。 */
export function bindInstructionCard(
  ctx: EnabledContext,
  request: ActivityRequest,
): CardResult {
  return withManagedActivity(ctx, request, MANAGE_DENIED, (activity) =>
    bindingsNotice(
      ctx,
      activity,
      "点下方「绑定群」会把指令填进输入框，补上群号或 #群短码再发送即可。",
    ),
  );
}

/** `cb:activity:unbind:<短码>:<群ID>:<页码>`：解绑固定动作，点一下就生效。 */
export function unbindFromCard(
  ctx: EnabledContext,
  request: ActivityRequest,
  groupId: string | undefined,
  page: number,
): CardResult {
  return withManagedActivity(ctx, request, MANAGE_DENIED, (activity) => {
    if (!groupId) {
      return activityDeniedCard("回调参数不完整，请重新打开绑定群卡片。");
    }
    const removed = ctx.activity.unbindGroup(activity.activityId, groupId);
    const label = ctx.helpers.displayGroup(groupId);
    return bindingsNotice(
      ctx,
      activity,
      removed
        ? `**结果**：已解绑 ${label}。`
        : `**结果**：${label} 本来就没有绑定（可能已经被解绑）。`,
      { page, bindUsage: false },
    );
  });
}

/** `/activity bind <#短码> <群号|#群短码>`。 */
export function handleActivityBind(
  ctx: EnabledContext,
  request: ActivityRequest,
  target: string | undefined,
): CardResult {
  return changeBinding(ctx, request, target, "bind");
}

/** `/activity unbind <#短码> <群号|#群短码>`。 */
export function handleActivityUnbind(
  ctx: EnabledContext,
  request: ActivityRequest,
  target: string | undefined,
): CardResult {
  return changeBinding(ctx, request, target, "unbind");
}

function changeBinding(
  ctx: EnabledContext,
  request: ActivityRequest,
  target: string | undefined,
  action: "bind" | "unbind",
): CardResult {
  const isBind = action === "bind";
  return withManagedActivity(
    ctx,
    request,
    `${isBind ? "绑定群" : "解绑群"}需要群管理员或活动发布者权限。`,
    (activity) => {
      const { activityId } = activity;
      const input = target?.trim();
      // 群号 / `#群短码` / 内部群 ID 都接受（走身份库，不会与活动短码混淆）
      const groupId = input
        ? ctx.helpers.resolveTargetGroupId(undefined, input)
        : undefined;
      if (!groupId) {
        return activityDeniedCard(
          `请提供群号或 #群短码：/activity ${action} ${codeOf(activity)} <群号|#群短码>`,
        );
      }
      const changed = isBind
        ? ctx.activity.bindGroup(activityId, groupId)
        : ctx.activity.unbindGroup(activityId, groupId);
      log.info("activity group binding changed", {
        activityId,
        groupId,
        action,
        changed,
        operator: request.userId,
      });
      return bindingsNotice(
        ctx,
        activity,
        changeText(action, changed, ctx.helpers.displayGroup(groupId)),
        { manageEntry: true },
      );
    },
  );
}

function changeText(
  action: "bind" | "unbind",
  changed: boolean,
  label: string,
): string {
  if (action === "bind") {
    return changed
      ? `**结果**：已绑定 ${label}（发布与满员广播都会发到这个群）。`
      : `**结果**：${label} 已经绑定过了。`;
  }
  return changed
    ? `**结果**：已解绑 ${label}。`
    : `**结果**：${label} 本来就没有绑定。`;
}

/** 提示行 + 绑定群子卡内容。 */
function bindingsNotice(
  ctx: EnabledContext,
  activity: Activity,
  notice: string,
  options: { page?: number; bindUsage?: boolean; manageEntry?: boolean } = {},
): CardResult {
  const code = codeOf(activity);
  return renderResult({
    title: `绑定群 ${code}`,
    lines: [
      notice,
      "",
      ...bindGroupsCardOf(ctx, activity, options.page ?? 1).markdown.split("\n"),
    ],
    rows: [
      [
        actionButton("bind", "绑定群", `/activity bind ${code} `, {
          fillOnly: true,
        }),
        viewButton("back", "返回配置", "activity", "config", code),
      ],
      ...(options.manageEntry
        ? [[viewButton("manage", "返回管理", "activity", "manage", code)]]
        : []),
    ],
    footer: [
      ...((options.bindUsage ?? true)
        ? [`绑定：/activity bind ${code} <群号|#群短码>`]
        : []),
      `解绑：/activity unbind ${code} <群号|#群短码>`,
    ],
  });
}

function bindGroupsCardOf(ctx: EnabledContext, activity: Activity, page: number) {
  return activityCardService(ctx).bindGroupsCard({
    activity,
    groups: ctx.activity.listBoundGroups(activity.activityId),
    page,
  });
}
