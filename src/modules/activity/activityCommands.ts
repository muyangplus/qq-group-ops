import { extractPageToken } from "../../bot/callbackData.js";
import { normalize, type CommandResult } from "../../bot/commandKit.js";
import { isEnabled, type EnabledContext } from "./activityAccess.js";
import { handleActivityBind, handleActivityUnbind } from "./activityBindingCommands.js";
import {
  activityConfigCard,
  activityInfoCard,
  activityListCard,
  activityManageCard,
  activityPreviewCard,
} from "./activityCardCommands.js";
import { ACTIVITY_USAGE, parseSignupPage } from "./activityFormat.js";
import {
  cancelActivity,
  closeActivity,
  copyActivity,
  handleActivityCreate,
  publishActivity,
  releaseSlot,
  resendActivityCard,
} from "./activityLifecycleCommands.js";
import { exportSignups, sendStatsImage, signupsCard } from "./activityReportCommands.js";
import { handleActivitySet } from "./activitySettingCommands.js";
import { shareActivity } from "./activityShare.js";
import {
  answerQuestion,
  joinActivity,
  quitActivity,
  toCommandResult,
} from "./activitySignupCommands.js";
import type { ActivityContext } from "./context.js";

export { applyActivitySetting } from "./activitySettingCommands.js";
export { activityCallbackCard } from "./callbacks.js";

/** `/activity` 指令入口：解析子指令与参数，分发到各处理函数。 */
export async function handleActivity(
  ctx: ActivityContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  if (!isEnabled(ctx)) {
    return { ok: false, text: "活动模块未启用。" };
  }
  if (parts[1]?.startsWith("#")) {
    return activityInfoCard(ctx, { userId, code: parts[1] });
  }
  const code = parts[2];
  const request = { userId, code, replyGroupId: groupId };
  switch (normalize(parts[1])) {
    case "":
    case "list":
    case "列表":
    case "查看":
      return handleActivityList(ctx, groupId, userId, parts);
    case "create":
    case "创建":
    case "新建":
      return handleActivityCreate(ctx, groupId, userId, parts.slice(2));
    case "set":
    case "设置":
    case "配置":
      return handleActivitySet(ctx, request, parts.slice(3));
    case "open":
    case "开始":
    case "发布":
      return publishActivity(ctx, request);
    case "copy":
    case "复制":
      return copyActivity(ctx, request, parts.slice(3).join(" "));
    case "share":
    case "分享":
      return shareActivity(ctx, request);
    case "close":
    case "关闭":
      return closeActivity(ctx, request);
    case "cancel":
    case "取消活动":
      return cancelActivity(ctx, request);
    case "join":
    case "报名":
      return toCommandResult(
        await joinActivity(ctx, {
          groupId,
          userId,
          code,
          note: parts.slice(3).join(" ").trim(),
        }),
      );
    case "answer":
    case "回答":
      return toCommandResult(
        await answerQuestion(
          ctx,
          { groupId, userId, code },
          {
            index: Number.parseInt(parts[3] ?? "", 10) - 1,
            answer: parts.slice(4).join(" "),
          },
        ),
      );
    case "quit":
    case "取消报名":
      return toCommandResult(await quitActivity(ctx, { groupId, userId, code }));
    case "info":
    case "详情":
      return activityInfoCard(ctx, request);
    case "signups":
    case "名单":
      return signupsCard(ctx, request, {
        page: parseSignupPage(parts),
        full: parts.includes("full"),
      });
    case "bind":
    case "绑定群":
      return handleActivityBind(ctx, request, parts[3]);
    case "unbind":
    case "解绑群":
      return handleActivityUnbind(ctx, request, parts[3]);
    case "manage":
    case "管理":
      return activityManageCard(ctx, request);
    case "config":
      return activityConfigCard(ctx, request);
    // 下面几个是管理卡按钮的等价指令（ADR-0116）
    case "preview":
      return activityPreviewCard(ctx, request);
    case "resend":
      return resendActivityCard(ctx, request);
    case "release":
      return releaseSlot(ctx, request);
    case "stats":
      return sendStatsImage(ctx, request);
    case "export":
      return exportSignups(ctx, request);
    default:
      return { ok: false, text: ACTIVITY_USAGE };
  }
}

function handleActivityList(
  ctx: EnabledContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): CommandResult {
  const { page, rest } = extractPageToken(parts);
  const targetGroupId =
    ctx.helpers.resolveTargetGroupId(groupId, rest[1] ?? rest[0]) ?? groupId;
  if (!targetGroupId) {
    return {
      ok: false,
      text: "用法：/activity（群内查看本群活动），或 /activity list <群号|#群短码> [+页码]",
    };
  }
  return activityListCard(ctx, targetGroupId, userId, page);
}
