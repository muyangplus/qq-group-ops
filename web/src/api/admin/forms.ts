import type { AdminApiEntityRef } from "@/api/admin/shared";
import { api } from "@/api/client";
import { query } from "@/api/query";

/** 信息收集表：列表、内容、新建、修改、发到群里、停止、删除、导出。 */

export interface AdminApiFormItem {
  /** 编号（含 `#`）。 */
  code: string;
  groupId: string;
  group: AdminApiEntityRef;
  title: string;
  intro: string;
  /** 题目原文，写法同报名附加问题。 */
  questions: string;
  open: boolean;
  count: number;
  createdBy: AdminApiEntityRef;
  createdAt: string;
  endsAt: string;
  closedAt?: string;
}

export interface AdminApiFormsView {
  items: AdminApiFormItem[];
  /** 停止收集几天后自动删除；`<= 0` = 不自动删。 */
  retentionDays: number;
}

export interface AdminApiFormDetail {
  form: AdminApiFormItem;
  /** 题目，与每份 `answers` 按位置对应。 */
  columns: string[];
  submissions: Array<{
    userId: string;
    user: AdminApiEntityRef;
    answers: string[];
    updatedAt: string;
  }>;
}

export interface AdminApiFormInput {
  title: string;
  intro: string;
  questions: string;
  /** ISO 时间。 */
  endsAt: string;
}

export interface AdminApiFormResult {
  /** `false` = 没做成，原因在 `message`（例如没发出去）。 */
  ok: boolean;
  message: string;
  form: AdminApiFormItem;
}

const path = (code: string, suffix = ""): string =>
  `/api/forms/${encodeURIComponent(code)}${suffix}`;

export const formsApi = {
  forms: (group?: string): Promise<AdminApiFormsView> =>
    api.get(`/api/forms${query({ group })}`),

  form: (code: string): Promise<AdminApiFormDetail> => api.get(path(code)),

  createForm: (group: string, input: AdminApiFormInput): Promise<AdminApiFormResult> =>
    api.post<AdminApiFormResult>("/api/forms", { group, ...input }),

  updateForm: (code: string, input: AdminApiFormInput): Promise<AdminApiFormResult> =>
    api.put<AdminApiFormResult>(path(code), input),

  /** 真实发送：群里会多一张卡片。 */
  sendForm: (code: string): Promise<AdminApiFormResult> =>
    api.post<AdminApiFormResult>(path(code, "/send")),

  closeForm: (code: string): Promise<AdminApiFormResult> =>
    api.post<AdminApiFormResult>(path(code, "/close")),

  removeForm: (code: string): Promise<{ ok: boolean; message: string }> =>
    api.del<{ ok: boolean; message: string }>(path(code)),

  /** 同源下载链接；`full` 才带填写人和填空题的内容。 */
  formExportUrl: (code: string, full: boolean): string =>
    path(code, `/export.csv${full ? "?full=1" : ""}`),
};
