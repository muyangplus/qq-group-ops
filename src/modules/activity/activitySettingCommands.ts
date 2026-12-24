import { runInBackground } from "../../kernel/backgroundTasks.js";
import { getLogger } from "../../kernel/logger.js";
import {
  formatError,
  normalize,
  viewButton,
  type CardResult,
  type CommandResult,
} from "../../bot/commandKit.js";
import type { Activity } from "./activity.js";
import {
  isEnabled,
  withManagedActivity,
  type ActivityRequest,
  type EnabledContext,
} from "./activityAccess.js";
import {
  announceActivityFull,
  notifyActivityChanged,
  notifyPromoted,
} from "./activityBroadcasts.js";
import {
  activityCardService,
  activityManageNotice,
  configCardOf,
} from "./activityCardCommands.js";
import { code as codeOf } from "./activityCards.js";
import { ruleField, type RuleKind, type RuleMode } from "./activityCore.js";
import { ACTIVITY_SET_USAGE } from "./activityFormat.js";
import {
  activityDeniedCard,
  cardResult,
  mentionLines,
  renderResult,
} from "./activityReplies.js";
import { ACTIVITY_NOTIFY_FIELDS, applyActivitySettingValue } from "./activitySettings.js";
import type { ActivityContext } from "./context.js";

/** 修改活动：`/activity set`、配置卡快捷按钮、学院 / 年级限制点选。 */

const log = getLogger("admin-commands");

/**
 * 应用一个字段（指令、按钮与管理后台共用一条路径）。
 *
 * `notify` 为真时，改到「当事人关心的字段」会给已报名 + 候补私信一次变更通知。
 */
export async function applyActivitySetting(
  ctx: ActivityContext,
  activity: Activity,
  field: string,
  value: string,
  notify: boolean,
): Promise<{ ok: boolean; text: string }> {
  if (!isEnabled(ctx)) {
    return { ok: false, text: "活动模块未启用。" };
  }
  return applyActivitySettingValue(ctx.activity, activity, field, value, {
    notify,
    announceFull: (activityId) => announceActivityFull(ctx, activityId),
    // 变更私信不阻塞回复
    notifyParticipants: (updated, changedField) => {
      runInBackground("activity-change-notify", () =>
        notifyActivityChanged(ctx, updated, changedField),
      );
    },
    notifyPromoted: (updated, promoted) => {
      for (const entry of promoted) {
        runInBackground("activity-promotion-notify", () =>
          notifyPromoted(ctx, updated, entry),
        );
      }
    },
  });
}

/** `/activity set <#短码> <字段> <值>`。 */
export async function handleActivitySet(
  ctx: EnabledContext,
  request: ActivityRequest,
  args: readonly string[],
): Promise<CommandResult> {
  return withManagedActivity(
    ctx,
    request,
    "只有群管理员或活动发布者可以修改活动。",
    async (activity): Promise<CommandResult> => {
      const field = normalize(args[0]);
      const value = args.slice(1).join(" ").trim();
      if (!field || value.length === 0) {
        return { ok: false, text: ACTIVITY_SET_USAGE };
      }
      const applied = await applyActivitySetting(
        ctx,
        activity,
        field,
        value,
        ACTIVITY_NOTIFY_FIELDS.has(field),
      );
      return applied.ok
        ? cardResult(configCardOf(ctx, reload(ctx, activity), request.userId))
        : applied;
    },
  );
}

/** `cb:activity:set:<短码>:<字段>:<值>`：配置卡 / 管理卡上的快捷设置。 */
export async function setFromCard(
  ctx: EnabledContext,
  request: ActivityRequest,
  field: string | undefined,
  value: string | undefined,
): Promise<CardResult> {
  return withManagedActivity(
    ctx,
    request,
    "修改活动需要群管理员或活动发布者权限。",
    async (activity) => {
      if (!field || value === undefined) {
        return activityDeniedCard("回调参数不完整，请重新打开配置卡。");
      }
      const { ok, text } = await applyActivitySetting(
        ctx,
        activity,
        field,
        value,
        // 按钮里写的是 `closeAt`，字段表的别名都是小写
        ACTIVITY_NOTIFY_FIELDS.has(normalize(field)),
      );
      const code = codeOf(activity);
      const lines = [
        ...mentionLines(ctx, request.replyGroupId, request.userId),
        ok ? text : `**结果**：${text}`,
        "",
        ...configCardOf(ctx, reload(ctx, activity), request.userId).markdown.split("\n"),
      ];
      if (!ok) {
        return renderResult(
          {
            title: "活动未修改",
            lines,
            rows: [[viewButton("config", "返回配置", "activity", "config", code)]],
          },
          false,
        );
      }
      return renderResult({
        title: `活动配置 ${code}`,
        lines,
        rows: [
          [
            viewButton("preview", "预览", "activity", "preview", code),
            viewButton("open", "开放报名", "activity", "open", code),
          ],
        ],
        footer: [`活动管理：/activity set ${code} <字段> <值>`],
      });
    },
  );
}

/**
 * `cb:activity:college|year:<短码>:<mode>:<页码>[:<取值>]`：学院 / 年级限制子卡。
 *
 * 带取值 = 切换该项（`clear` = 清空）；不带 = 只看。处理完回到同一张子卡。
 */
export function toggleRuleCard(
  ctx: EnabledContext,
  request: ActivityRequest,
  input: { kind: RuleKind; mode: RuleMode; page: number; option: string | undefined },
): CardResult {
  const { kind, mode, page, option } = input;
  return withManagedActivity(
    ctx,
    request,
    "修改限制需要群管理员或活动发布者权限。",
    (activity) => {
      const { activityId } = activity;
      if (option !== undefined) {
        const error = toggleRule(ctx, activity, kind, mode, option.trim());
        if (error !== undefined) {
          return activityManageNotice(ctx, request, activityId, {
            ok: false,
            text: `**结果**：${error}`,
          });
        }
        log.info("activity rule toggled", {
          activityId,
          kind,
          mode,
          option,
          userId: request.userId,
        });
      }
      const card = activityCardService(ctx).rulesCard({
        activity: reload(ctx, activity),
        kind,
        mode,
        page,
      });
      const label = kind === "college" ? "学院限制" : "年级限制";
      return {
        ok: true,
        text: card.text,
        rich: {
          ...card,
          markdown: `**${label}**\n${card.markdown}`,
          text: `【${label}】\n${card.text}`,
        },
      };
    },
  );
}

/** 在当前名单里切换一个取值；失败时返回原因。 */
function toggleRule(
  ctx: EnabledContext,
  activity: Activity,
  kind: RuleKind,
  mode: RuleMode,
  option: string,
): string | undefined {
  if (option.length === 0) {
    return "没有识别到要切换的取值。";
  }
  const field = ruleField(kind, mode);
  const selected = new Set(activity[field]);
  if (option === "clear") {
    selected.clear();
  } else if (!selected.delete(option)) {
    selected.add(option);
  }
  try {
    ctx.activity.updateActivity(activity.activityId, {
      [field]: [...selected].sort(),
    });
    return undefined;
  } catch (error) {
    return formatError(error);
  }
}

function reload(ctx: EnabledContext, { activityId }: Activity): Activity {
  return ctx.activity.getActivity(activityId);
}
