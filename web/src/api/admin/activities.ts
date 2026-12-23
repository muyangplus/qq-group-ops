import type { AdminApiEntityRef, AdminApiPage } from "@/api/admin/shared";
import { api } from "@/api/client";
import { query } from "@/api/query";

/** 活动：列表、状态、字段、发布群、名单导出。 */

export type AdminApiActivityAction = "open" | "close" | "cancel";

/** 改状态时要不要对外发消息；不传就只改状态。 */
export interface AdminApiActivityStatusOptions {
  /** 只对 `open` 有效：往发布群发活动卡片。 */
  sendCards?: boolean;
  /** 只对 `cancel` 有效：私信已报名和候补的人。 */
  notify?: boolean;
}

export interface AdminApiActivityItem {
  activityId: string;
  code: string;
  title: string;
  /** 内部群 id；展示用 `group`。 */
  groupId: string;
  status: string;
  capacity?: number;
  registered: number;
  /** 候补人数。 */
  waitlisted?: number;
  createdAt: string;
  /** 报名截止时间（ISO）；未设置时缺省。 */
  closeAt?: string;
  /** 活动开始时间（ISO）；没填时缺省。 */
  startAt?: string;
  /** 开始前多少分钟私信已报名的人；不提醒时缺省。 */
  remindBeforeMinutes?: number;
  /** 报名附加问题，写法同 `/activity set questions`；没有时缺省。 */
  questions?: string;
  /** 开放报名并发卡片时，是否还会在群里 @全体成员。 */
  mentionAll?: boolean;
  group: AdminApiEntityRef;
  /** 发布 / 广播目标群；没有任何绑定行时回落到归属群，至少一项。 */
  boundGroups: AdminApiEntityRef[];
}

export interface AdminApiActivityResult {
  activityId: string;
  code: string;
  groupId: string;
  status: string;
  message: string;
  /** 开放时选了发卡片才有：各发布群的发送结果。 */
  delivery?: { sent: AdminApiEntityRef[]; failed: AdminApiEntityRef[] };
}

/** 活动创建 / 绑定 / 解绑的写结果（`activity` 是回读后的最新快照）。 */
export interface AdminApiActivityWriteResult {
  activity: AdminApiActivityItem;
  boundGroups: AdminApiEntityRef[];
  message: string;
}

/** 活动分享链接（`POST /api/activities/:code/share`）。 */
export interface AdminApiActivityShareResult {
  code: string;
  title: string;
  status: string;
  url: string;
}

/** 活动字段目录（`GET /api/activities/fields`）：与指令层 `/activity set` 同一份字段表。 */
export interface AdminApiActivitySettingField {
  /** 规范字段名（提交给后端的就是它）。 */
  field: string;
  label: string;
  kind:
    | "text"
    | "textarea"
    | "number"
    | "link"
    | "datetime"
    | "toggle"
    | "list"
    | "years"
    | "mode"
    | "lead"
    | "questions";
  /** 指令层也接受的别名（含中文）。 */
  aliases: string[];
  /** 能否用 `clear` 清空 / 复位。 */
  clearable: boolean;
  hint: string;
  /** 改完是否会私信已报名 / 候补者。 */
  notifiesParticipants: boolean;
}

/** 改活动字段的结果（`PUT /api/activities/:code`）。 */
export interface AdminApiActivityUpdateResult {
  activity: AdminApiActivityItem;
  field: string;
  fieldLabel: string;
  before: string;
  after: string;
  message: string;
}

export const activitiesApi = {
  activities: (params: {
    page?: number | undefined;
    pageSize?: number | undefined;
    group?: string | undefined;
    status?: string | undefined;
  } = {}): Promise<AdminApiPage<AdminApiActivityItem>> =>
    api.get(`/api/activities${query(params)}`),

  setActivityStatus: (
    code: string,
    action: AdminApiActivityAction,
    options?: AdminApiActivityStatusOptions,
  ): Promise<AdminApiActivityResult> =>
    api.post<AdminApiActivityResult>(
      `/api/activities/${encodeURIComponent(code)}/${action}`,
      options,
    ),

  /** 活动字段目录：与指令层 `/activity set` 同一份字段表（登录即可读）。 */
  activitySettingFields: async (): Promise<AdminApiActivitySettingField[]> =>
    (
      await api.get<{ fields: AdminApiActivitySettingField[] }>(
        "/api/activities/fields",
      )
    ).fields,

  /**
   * 改一个活动字段：`field` / `value` 的写法与 `/activity set` 完全一致
   * （所以 `clear` 清空、中文别名、连带通知都照旧）。
   */
  updateActivityField: (
    code: string,
    field: string,
    value: string,
  ): Promise<AdminApiActivityUpdateResult> =>
    api.put<AdminApiActivityUpdateResult>(
      `/api/activities/${encodeURIComponent(code)}`,
      { field, value },
    ),

  /** 新建活动：只建草稿（不广播），并自动绑定创建群。 */
  createActivity: (group: string, title: string): Promise<AdminApiActivityWriteResult> =>
    api.post<AdminApiActivityWriteResult>("/api/activities", { group, title }),

  /** 复制成新草稿：不带报名和时间。 */
  copyActivity: (code: string, title: string): Promise<AdminApiActivityWriteResult> =>
    api.post<AdminApiActivityWriteResult>(
      `/api/activities/${encodeURIComponent(code)}/copy`,
      { title },
    ),

  /** 向 QQ 要一条分享链接。 */
  shareActivity: (code: string): Promise<AdminApiActivityShareResult> =>
    api.post<AdminApiActivityShareResult>(
      `/api/activities/${encodeURIComponent(code)}/share`,
    ),

  /** 绑定发布群；重复绑定是幂等空操作（消息会说明已绑过）。 */
  bindActivityGroup: (
    code: string,
    group: string,
  ): Promise<AdminApiActivityWriteResult> =>
    api.post<AdminApiActivityWriteResult>(
      `/api/activities/${encodeURIComponent(code)}/groups`,
      { group },
    ),

  /** 解绑发布群；解到没有任何绑定行时会回落到归属群。 */
  unbindActivityGroup: (
    code: string,
    group: string,
  ): Promise<AdminApiActivityWriteResult> =>
    api.del<AdminApiActivityWriteResult>(
      `/api/activities/${encodeURIComponent(code)}/groups/${encodeURIComponent(group)}`,
    ),
};
