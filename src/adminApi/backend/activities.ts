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
  AdminApiActivityItem,
} from "../contract/index.js";
import type { AdminApiEntities, AdminApiEntityRef } from "../entityRef.js";
import { badRequest, notFound } from "../errors.js";
import { orBadRequest, requireService, type AdminApiBackendContext } from "./context.js";

const log = getLogger("admin-api");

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
      boundGroupIds: deps.activity.listBoundGroups(activityId),
      entities,
    });
  };

  return {
    activities: async () =>
      deps.activity.listAllActivities().map((activity) => activityItem(activity.activityId)),

    setActivityStatus: async (rawCode, action, actorId) => {
      const activity = requireActivity(rawCode);
      requireGroupAdmin(actorId, activity.groupId, "变更活动状态");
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
      });
      return {
        activityId: updated.activityId,
        code: updated.code,
        groupId: updated.groupId,
        status: updated.status,
        message: `活动状态已更新为 ${updated.status}。`,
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
        message: `已新建活动草稿 ${activityLabel(created)}「${created.title}」。默认只绑定创建群；需要发到别的群请再绑定，点「开放报名」才会广播。`,
      };
    },

    updateActivity: async (input) => {
      const activity = requireActivity(input.code);
      requireGroupAdmin(input.actorId, activity.groupId, "修改活动信息");
      const apply = requireService(
        deps.updateActivitySetting,
        "改活动字段需要机器人进程内的管理监听口（只读巡检模式不提供）。",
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
          ? `已把 ${activityLabel(activity)} 绑定到该群：开放报名时会往它发卡。`
          : "这个群之前就已经绑定了，无需重复绑定。",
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
          : `活动 ${activityLabel(activity)} 本来就没绑这个群：${input.groupId}`,
      });
      return {
        activity: activityItem(activity.activityId),
        boundGroups: boundGroupsOf(activity.activityId),
        message: removed
          ? "已解绑：之后再开放报名不会往那个群发卡。"
          : "这个群本来就没绑定，无需解绑。",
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
    | "questions"
  >,
  extra: {
    code: string;
    registered: number;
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
    ...(activity.capacity !== undefined ? { capacity: activity.capacity } : {}),
    registered: extra.registered,
    createdAt: activity.createdAt.toISOString(),
    group: entities.group(activity.groupId),
    boundGroups: extra.boundGroupIds.map((groupId) => entities.group(groupId)),
    ...(activity.closeAt !== undefined
      ? { closeAt: activity.closeAt.toISOString() }
      : {}),
    ...(activity.questions?.length
      ? { questions: formatQuestions(activity.questions) }
      : {}),
  };
}
