import type { AdminApiEntityRef } from "@/api/admin/shared";
import { api } from "@/api/client";
import { query } from "@/api/query";

/** 举报和意见：列表、处理、开关。 */

export interface AdminApiFeedbackItem {
  /** 编号（含 `#`）。 */
  code: string;
  groupId: string;
  group: AdminApiEntityRef;
  kind: "report" | "suggestion";
  /** 空串 = 已按本人要求删除。 */
  content: string;
  /** 被举报的 QQ 号，提交人自己填的。 */
  targetQq?: string;
  /** 这个 QQ 号绑定的人；没绑定过时缺省。 */
  target?: AdminApiEntityRef;
  /** 只有本群群管理员以上才拿得到。 */
  submitter?: AdminApiEntityRef;
  status: string;
  handler?: AdminApiEntityRef;
  note: string;
  createdAt: string;
  handledAt?: string;
}

export interface AdminApiFeedbackView {
  items: AdminApiFeedbackItem[];
  pendingCount: number;
  /** 打开了举报和意见箱的群。 */
  enabledGroups: string[];
}

export const feedbackApi = {
  feedback: (params: {
    group?: string | undefined;
    status?: string | undefined;
  }): Promise<AdminApiFeedbackView> => api.get(`/api/feedback${query(params)}`),

  decideFeedback: (
    code: string,
    decision: "done" | "dismiss",
    note: string,
  ): Promise<{ message: string }> =>
    api.post<{ message: string }>(
      `/api/feedback/${encodeURIComponent(code)}/${decision}`,
      { note },
    ),

  setFeedbackBox: (group: string, enabled: boolean): Promise<{ message: string }> =>
    api.put<{ message: string }>("/api/feedback/box", { group, enabled }),
};
