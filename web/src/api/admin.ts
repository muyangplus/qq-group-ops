import { accessApi } from "@/api/admin/access";
import { activitiesApi } from "@/api/admin/activities";
import { announcementsApi } from "@/api/admin/announcements";
import { auditApi } from "@/api/admin/audit";
import { feedbackApi } from "@/api/admin/feedback";
import { formsApi } from "@/api/admin/forms";
import { joinApi } from "@/api/admin/join";
import { joinListApi } from "@/api/admin/joinList";
import { notifyApi } from "@/api/admin/notify";
import { opsApi } from "@/api/admin/ops";
import { peopleApi } from "@/api/admin/people";
import { privateApi } from "@/api/admin/private";
import { reportsApi } from "@/api/admin/reports";
import { rulesApi } from "@/api/admin/rules";
import { sanctionsApi } from "@/api/admin/sanctions";
import { settingsApi } from "@/api/admin/settings";

export type * from "@/api/admin/access";
export type * from "@/api/admin/activities";
export type * from "@/api/admin/announcements";
export type * from "@/api/admin/audit";
export type * from "@/api/admin/feedback";
export type * from "@/api/admin/forms";
export type * from "@/api/admin/join";
export type * from "@/api/admin/joinList";
export type * from "@/api/admin/notify";
export type * from "@/api/admin/ops";
export type * from "@/api/admin/people";
export type * from "@/api/admin/private";
export type * from "@/api/admin/reports";
export type * from "@/api/admin/rules";
export type * from "@/api/admin/sanctions";
export type * from "@/api/admin/settings";
export type * from "@/api/admin/shared";

/**
 * 管理 API 的类型化封装（E2-c），按业务域拆在 `api/admin/` 下，这里只做汇总。
 *
 * 形状与 `src/adminApi` 的返回体一一对应；页面只从这里引用，不直接拼 URL ——
 * 端点变更时改对应的域文件即可（守卫测试会检查端点字符串）。
 */
export const adminApi = {
  ...accessApi,
  ...activitiesApi,
  ...announcementsApi,
  ...auditApi,
  ...feedbackApi,
  ...formsApi,
  ...joinApi,
  ...joinListApi,
  ...notifyApi,
  ...opsApi,
  ...peopleApi,
  ...privateApi,
  ...reportsApi,
  ...rulesApi,
  ...sanctionsApi,
  ...settingsApi,
};
