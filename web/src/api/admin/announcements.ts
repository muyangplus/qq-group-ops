import type { AdminApiEntityRef } from "@/api/admin/shared";
import { api } from "@/api/client";
import { query } from "@/api/query";

/** 定时发言（本群群管理员 130）。 */

/** 一条定时发言（`GET /api/scheduled-announcements?group=`，本群群管 130）。 */
export interface AdminApiAnnouncementItem {
  id: string;
  /** 内部群 ID（详情行里给完整值，列表用 `group`）。 */
  groupId: string;
  group: AdminApiEntityRef;
  /** cron 原文（标准 5 段，本地时区）。 */
  cron: string;
  /** 解析不了时的原因（正常时缺省）。 */
  cronError?: string;
  enabled: boolean;
  mode: "text" | "card";
  title: string;
  text: string;
  quote?: string;
  buttons: Array<{ label: string; command: string; reply: boolean }>;
  /** 随发言一起发的图片；换图后 `file` 会变。 */
  image?: { file: string; bytes: number };
  /** 到点时 @全体成员。 */
  mentionAll: boolean;
  reference: boolean;
  /** 后五次执行时间（`YYYY-MM-DD HH:mm`，本地时区）。 */
  nextTimes: string[];
  lastFiredAt?: string;
  createdBy: AdminApiEntityRef;
  createdAt: string;
  updatedBy?: AdminApiEntityRef;
  updatedAt: string;
}

/** 定时发言列表（外加总开关与每小时上限，页面据此提示）。 */
export interface AdminApiAnnouncementsView {
  items: AdminApiAnnouncementItem[];
  total: number;
  /** 总开关（热配置）：关着时任务照旧保留，但一条都不会触发。 */
  enabled: boolean;
  hourlyLimit: number;
  /** @全体成员的总开关；关着时勾了也不会 @。 */
  mentionEveryoneEnabled: boolean;
}

/** 定时发言的新建 / 修改入参（只传要改的字段）。 */
export interface AdminApiAnnouncementInput {
  mode?: "text" | "card";
  title?: string;
  text?: string;
  quote?: string;
  reference?: boolean;
  mentionAll?: boolean;
  buttons?: Array<{ label: string; command: string; reply?: boolean }>;
}

/** 定时发言写回执（增 / 改 / 启停 / 删 / 试发）。 */
export interface AdminApiAnnouncementResult {
  ok: boolean;
  message: string;
  announcement?: AdminApiAnnouncementItem;
  announcements: AdminApiAnnouncementsView;
}

const itemPath = (id: string): string =>
  `/api/scheduled-announcements/${encodeURIComponent(id)}`;

/** 写端点回 `{ ok, result }`，页面只要里面的回执。 */
async function resultOf(
  response: Promise<{ result: AdminApiAnnouncementResult }>,
): Promise<AdminApiAnnouncementResult> {
  return (await response).result;
}

/** 预览图地址；带上文件名，换图后浏览器会重新取。 */
export function announcementImageUrl(item: AdminApiAnnouncementItem): string {
  return `${itemPath(item.id)}/image${query({ v: item.image?.file ?? "" })}`;
}

export const announcementsApi = {
  /**
   * 定时发言列表（本群群管 130）：与群里 `/announce` 同一份数据，
   * 每项都带**后五次执行时间**。
   */
  announcements: (groupId: string): Promise<AdminApiAnnouncementsView> =>
    api.get<AdminApiAnnouncementsView>(
      `/api/scheduled-announcements${query({ group: groupId })}`,
    ),

  /** 新建一条定时发言（默认停用；形态 / 正文 / 按钮的校验与指令层同一份）。 */
  createAnnouncement: (
    group: string,
    cron: string,
    content: AdminApiAnnouncementInput,
  ): Promise<AdminApiAnnouncementResult> =>
    resultOf(api.post("/api/scheduled-announcements", { group, cron, ...content })),

  /** 改一条（只传要改的：`cron` / `enabled` / 内容字段）。 */
  updateAnnouncement: (
    id: string,
    patch: AdminApiAnnouncementInput & { cron?: string; enabled?: boolean },
  ): Promise<AdminApiAnnouncementResult> => resultOf(api.put(itemPath(id), patch)),

  /** 加图片或换一张；`data` 是 base64。 */
  setAnnouncementImage: (
    id: string,
    data: string,
  ): Promise<AdminApiAnnouncementResult> =>
    resultOf(api.post(`${itemPath(id)}/image`, { data })),

  /** 去掉图片。 */
  removeAnnouncementImage: (id: string): Promise<AdminApiAnnouncementResult> =>
    resultOf(api.del(`${itemPath(id)}/image`)),

  /** 删除一条（不可逆；页面要二次确认）。 */
  removeAnnouncement: (id: string): Promise<AdminApiAnnouncementResult> =>
    resultOf(api.del(itemPath(id))),

  /** 立即发一条试试（真实发送，计入每小时上限）。 */
  sendAnnouncement: (id: string): Promise<AdminApiAnnouncementResult> =>
    resultOf(api.post(`${itemPath(id)}/send`)),
};
