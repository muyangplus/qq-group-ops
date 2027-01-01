import { formatError } from "../../bot/commandKit.js";
import { QQOfficialAPIError } from "../../infra/qq/qqOfficialError.js";
import { ActivityStatus } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import type { Activity } from "../../modules/activity/activity.js";
import { ACTIVITY_SET_USAGE } from "../../modules/activity/activityFormat.js";
import {
  activitySettingField,
  describeActivitySetting,
} from "../../modules/activity/activitySettings.js";
import { formatQuestions } from "../../modules/activity/activitySignupForm.js";
import type {
  AdminApiActivitiesReaders,
  AdminApiActivitiesWriters,
  AdminApiActivityAction,
  AdminApiActivityItem,
  AdminApiActivityResult,
} from "../contract/index.js";
import type { AdminApiEntities, AdminApiEntityRef } from "../entityRef.js";
import { badRequest, notFound, qqRejected } from "../errors.js";
import { orBadRequest, requireService, type AdminApiBackendContext } from "./context.js";

const log = getLogger("admin-api");

/** 只改状态、不往群里发消息时的回执。 */
const STATUS_MESSAGES: Record<AdminApiActivityAction, string> = {
  open: "已开放报名，未向群内发送卡片。",
  close: "已结束报名。",
  cancel: "已取消活动，未通知报名成员。",
};

/** 取消并选了通知时的回执；`count` 为 undefined 表示通知服务没启用。 */
function cancelMessage(count: number | undefined): string {
  if (count === undefined) {
    return "已取消活动，但通知功能未启用，未私信通知报名成员。";
  }
  return count === 0
    ? "已取消活动，无人报名，无需通知。"
    : `已取消活动，正在私信通知 ${count} 名已报名和候补的成员。`;
}

export function createActivitiesBackend(
  ctx: AdminApiBackendContext,
): AdminApiActivitiesReaders & AdminApiActivitiesWriters {
  const { deps, entities, audit, requireGroupAdmin } = ctx;

  const requireActivity = (raw: string) => {
    const code = raw.trim();
    if (code.length === 0) {
      throw badRequest("缺少活动短码。");
    }
    const activity = deps.activity.findByCode(code);
    if (!activity) {
      throw notFound(`活动不存在：${code}`);
    }
    return activity;
  };

  /** 已绑定的发布群（展示信息）。 */
  const boundGroupsOf = (activityId: string): AdminApiEntityRef[] =>
    deps.activity
      .listBoundGroups(activityId)
      .map((groupId) => entities.group(groupId));

  const activityItem = (activityId: string): AdminApiActivityItem => {
    const activity = deps.activity.getActivity(activityId);
    return activityItemOf(activity, {
      code: activity.code,
      registered: deps.activity.countRegistrations(activityId),
      waitlisted: deps.activity.listWaitlist(activityId).length,
      boundGroupIds: deps.activity.listBoundGroups(activityId),
      entities,
    });
  };

  /** 往发布群发卡片并写审计；返回给页面的结果说明。 */
  const announce = async (
    activity: Activity,
    actorId: string,
    send: NonNullable<typeof deps.announceActivity>,
  ): Promise<Pick<AdminApiActivityResult, "message" | "delivery">> => {
    const { sent, failed, mentions } = requireService(
      await send(activity.activityId, actorId),
      "报名已开放，但活动模块未启用，卡片未发送。",
    );
    const names = (groupIds: readonly string[]): string =>
      groupIds.map((groupId) => entities.group(groupId).label).join("、");
    audit({
      groupId: activity.groupId,
      actorId,
      action: "admin_api:activity_announce",
      ok: failed.length === 0,
      reason: `活动=${activity.code} 卡片成功=${sent.length} 失败=${failed.length}`,
    });
    const mentioned = mentions?.mentioned ?? [];
    return {
      message: [
        "已开放报名。",
        sent.length > 0 ? `活动卡片已发送到：${names(sent)}。` : "",
        failed.length > 0
          ? `发送失败：${names(failed)}。请先在群内确认，如确未收到，再私信机器人发送 /activity manage ${activity.code}，点击「重发卡片」。`
          : "",
        mentioned.length > 0 ? `已 @全体：${names(mentioned)}。` : "",
        ...(mentions?.missed ?? []).map(
          ({ groupId, reason }) => `未 @全体：${names([groupId])}（${reason}）。`,
        ),
      ].join(""),
      delivery: {
        sent: sent.map((groupId) => entities.group(groupId)),
        failed: failed.map((groupId) => entities.group(groupId)),
      },
    };
  };

  return {
    activities: async () =>
      deps.activity.listAllActivities().map((activity) => activityItem(activity.activityId)),

    setActivityStatus: async (rawCode, action, actorId, options) => {
      const activity = requireActivity(rawCode);
      requireGroupAdmin(actorId, activity.groupId, "变更活动状态");
      // 先确认能发再改状态，免得报名开了、卡片却发不了
      const send =
        action === "open" && options?.sendCards
          ? requireService(
              deps.announceActivity,
              "当前进程无法向群内发送卡片（只读巡检模式）。可改为选择「仅开放，不发送卡片」。",
            )
          : undefined;
      const notifyCancelled =
        action === "cancel" && options?.notify
          ? requireService(
              deps.notifyActivityCancelled,
              "当前进程无法发送私信（只读巡检模式）。可改为选择「仅取消，不通知」。",
            )
          : undefined;
      const updated =
        action === "open"
          ? deps.activity.openActivity(activity.activityId)
          : action === "close"
            ? deps.activity.closeActivity(activity.activityId)
            : deps.activity.cancelActivity(activity.activityId);
      audit({
        groupId: activity.groupId,
        actorId,
        action: `admin_api:activity_${action}`,
        reason: `活动=${activity.code} 状态=${activity.status}→${updated.status}`,
      });
      log.info("admin api activity status changed", {
        activityId: activity.activityId,
        actorId,
        action,
        sendCards: send !== undefined,
        notify: notifyCancelled !== undefined,
      });
      const outcome = send
        ? await announce(updated, actorId, send)
        : {
            message: notifyCancelled
              ? cancelMessage(notifyCancelled(updated.activityId))
              : STATUS_MESSAGES[action],
          };
      return {
        activityId: updated.activityId,
        code: updated.code,
        groupId: updated.groupId,
        status: updated.status,
        ...outcome,
      };
    },

    exportActivityCsv: async (rawCode, actorId, options) => {
      const activity = requireActivity(rawCode);
      requireGroupAdmin(actorId, activity.groupId, "导出活动名单");
      const registrations = deps.activity.listRegistrations(activity.activityId);
      const waitlist = deps.activity.listWaitlist(activity.activityId);
      const csv = deps.activityExport.buildCsv({
        activity,
        registrations,
        waitlist,
        answers: deps.activity.answersOf(activity.activityId),
        operatorId: actorId,
        maskPii: !options.full,
      });
      const rows = registrations.length + waitlist.length;
      audit({
        groupId: activity.groupId,
        actorId,
        action: "admin_api:activity_export",
        reason: `活动=${activity.code} 行=${rows} 含隐私=${options.full ? "是" : "否"}`,
      });
      log.info("admin api exported activity csv", {
        activityId: activity.activityId,
        actorId,
        rows,
        full: options.full,
      });
      return {
        filename: `activity-${activity.code}.csv`,
        csv,
        rows,
        full: options.full,
      };
    },

    createActivity: async (input) => {
      const groupId = input.groupId.trim();
      requireGroupAdmin(input.actorId, groupId, "新建活动");
      const created = orBadRequest(() =>
        deps.activity.createActivity({
          groupId,
          title: input.title,
          createdBy: input.actorId,
        }),
      );
      audit({
        groupId,
        actorId: input.actorId,
        action: "admin_api:activity_create",
        reason: `活动 ${activityLabel(created)}「${created.title}」（草稿）`,
      });
      log.info("admin api created activity", {
        activityId: created.activityId,
        groupId,
        actorId: input.actorId,
      });
      return {
        activity: activityItem(created.activityId),
        // 与指令层一致：创建活动自动绑定创建群，这里如实回读绑定集合。
        boundGroups: boundGroupsOf(created.activityId),
        message: `已新建活动草稿 ${activityLabel(created)}「${created.title}」。默认仅绑定创建群；如需发送到其他群，请另行绑定。点击「开放报名」时可选择将卡片发送到群。`,
      };
    },

    copyActivity: async (input) => {
      const source = requireActivity(input.code);
      requireGroupAdmin(input.actorId, source.groupId, "复制活动");
      const copy = orBadRequest(() =>
        deps.activity.copyActivity(source.activityId, {
          createdBy: input.actorId,
          title: input.title,
        }),
      );
      audit({
        groupId: copy.groupId,
        actorId: input.actorId,
        action: "admin_api:activity_copy",
        reason: `从 ${activityLabel(source)} 复制出 ${activityLabel(copy)}「${copy.title}」（草稿）`,
      });
      return {
        activity: activityItem(copy.activityId),
        boundGroups: boundGroupsOf(copy.activityId),
        message: `已复制为新草稿 ${activityLabel(copy)}「${copy.title}」，未包含报名名单和时间。请设置时间后再开放报名。`,
      };
    },

    shareActivity: async (input) => {
      const activity = requireActivity(input.code);
      requireGroupAdmin(input.actorId, activity.groupId, "分享活动");
      if (activity.status === ActivityStatus.Cancelled) {
        throw badRequest("活动已取消，不能再分享。");
      }
      const createLink = requireService(
        deps.createActivityShareLink,
        "当前进程无法向 QQ 获取链接（只读巡检模式）。",
      );
      let url: string;
      try {
        url = await createLink(activity);
      } catch (error) {
        throw qqRejected(
          `QQ 未返回分享链接：${error instanceof QQOfficialAPIError ? error.reason : formatError(error)}`,
        );
      }
      audit({
        groupId: activity.groupId,
        actorId: input.actorId,
        action: "admin_api:activity_share",
        reason: `活动 ${activityLabel(activity)}「${activity.title}」生成分享链接`,
      });
      return { code: activity.code, title: activity.title, status: activity.status, url };
    },

    updateActivity: async (input) => {
      const activity = requireActivity(input.code);
      requireGroupAdmin(input.actorId, activity.groupId, "修改活动信息");
      const apply = requireService(
        deps.updateActivitySetting,
        "修改活动字段需使用机器人进程内的管理监听口（只读巡检模式不提供）。",
      );
      const field = input.field.trim();
      const info = activitySettingField(field);
      if (!info) {
        throw badRequest(ACTIVITY_SET_USAGE);
      }
      const before = describeActivitySetting(activity, info.field);
      const result = await apply(activity.activityId, field, input.value);
      if (!result.ok) {
        // 与 `PUT /api/rules` 同口径：值不合法不落库、不写审计，中文原因原样给界面。
        throw badRequest(result.text);
      }
      const title = describeActivitySetting(activity, "title");
      const after = describeActivitySetting(
        deps.activity.getActivity(activity.activityId),
        info.field,
      );
      audit({
        groupId: activity.groupId,
        actorId: input.actorId,
        action: "admin_api:activity_update",
        reason: `活动 ${activityLabel(activity)}「${title}」${info.label}：${before} → ${after}`,
      });
      log.info("admin api updated activity", {
        activityId: activity.activityId,
        groupId: activity.groupId,
        field: info.field,
        actorId: input.actorId,
      });
      return {
        activity: activityItem(activity.activityId),
        field,
        fieldLabel: info.label,
        before,
        after,
        message: result.text,
      };
    },

    bindActivityGroup: async (input) => {
      const activity = requireActivity(input.code);
      requireGroupAdmin(input.actorId, activity.groupId, "绑定活动发布群");
      // 开放报名会往发布群发卡片：目标群也必须归操作者管，不能把卡片发进别人的群（ADR-0093）
      requireGroupAdmin(input.actorId, input.groupId, "把活动绑定到该群");
      const added = deps.activity.bindGroup(activity.activityId, input.groupId);
      audit({
        groupId: activity.groupId,
        actorId: input.actorId,
        action: "admin_api:activity_bind",
        reason: `活动 ${activityLabel(activity)} 绑定发布群 ${input.groupId}${added ? "" : "（已绑定过）"}`,
      });
      log.info("admin api bound activity group", {
        activityId: activity.activityId,
        bound: input.groupId,
        actorId: input.actorId,
        added,
      });
      return {
        activity: activityItem(activity.activityId),
        boundGroups: boundGroupsOf(activity.activityId),
        message: added
          ? `已把 ${activityLabel(activity)} 绑定到该群：开放报名并选择发送卡片时会发送到该群。`
          : "该群已绑定，无需重复绑定。",
      };
    },

    unbindActivityGroup: async (input) => {
      const activity = requireActivity(input.code);
      requireGroupAdmin(input.actorId, activity.groupId, "解绑活动发布群");
      const removed = deps.activity.unbindGroup(
        activity.activityId,
        input.groupId,
      );
      audit({
        groupId: activity.groupId,
        actorId: input.actorId,
        action: "admin_api:activity_unbind",
        ok: removed,
        reason: removed
          ? `活动 ${activityLabel(activity)} 解绑发布群 ${input.groupId}`
          : `活动 ${activityLabel(activity)} 未绑定该群：${input.groupId}`,
      });
      return {
        activity: activityItem(activity.activityId),
        boundGroups: boundGroupsOf(activity.activityId),
        message: removed
          ? "已解绑，后续开放报名时不再向该群发送卡片。"
          : "该群未绑定，无需解绑。",
      };
    },
  };
}

/** 活动在审计与回执里的标签（`#活动短码`）。 */
function activityLabel(activity: { code: string }): string {
  return `#${activity.code}`;
}

/** 活动 → API 形状（机器人进程与只读巡检共用；计数与绑定群由调用方给）。 */
export function activityItemOf(
  activity: Pick<
    Activity,
    | "activityId"
    | "title"
    | "groupId"
    | "status"
    | "capacity"
    | "createdAt"
    | "closeAt"
    | "startAt"
    | "remindBeforeMinutes"
    | "questions"
    | "mentionAll"
  >,
  extra: {
    code: string;
    registered: number;
    waitlisted: number;
    boundGroupIds: readonly string[];
    entities: AdminApiEntities;
  },
): AdminApiActivityItem {
  const { entities } = extra;
  return {
    activityId: activity.activityId,
    code: extra.code,
    title: activity.title,
    groupId: activity.groupId,
    status: activity.status,
    mentionAll: activity.mentionAll,
    ...(activity.capacity !== undefined ? { capacity: activity.capacity } : {}),
    registered: extra.registered,
    waitlisted: extra.waitlisted,
    createdAt: activity.createdAt.toISOString(),
    group: entities.group(activity.groupId),
    boundGroups: extra.boundGroupIds.map((groupId) => entities.group(groupId)),
    ...(activity.closeAt !== undefined
      ? { closeAt: activity.closeAt.toISOString() }
      : {}),
    ...(activity.startAt !== undefined
      ? { startAt: activity.startAt.toISOString() }
      : {}),
    ...(activity.remindBeforeMinutes !== undefined
      ? { remindBeforeMinutes: activity.remindBeforeMinutes }
      : {}),
    ...(activity.questions?.length
      ? { questions: formatQuestions(activity.questions) }
      : {}),
  };
}
