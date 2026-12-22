import type { AdminApiEntityRef } from "@/api/admin/shared";
import { api } from "@/api/client";

/** 私信（平台超管 240）：常见问答。 */

export interface AdminApiFaqItem {
  id: string;
  question: string;
  keywords: string[];
  answer: string;
  enabled: boolean;
  updatedBy: AdminApiEntityRef;
  updatedAt: string;
}

export interface AdminApiFaqInput {
  question: string;
  keywords: string[];
  answer: string;
}

/** 写回执带整份新列表，页面直接替换。 */
export interface AdminApiFaqResult {
  ok: boolean;
  message: string;
  faqs: AdminApiFaqItem[];
}

const faqPath = (id: string): string =>
  `/api/private/faqs/${encodeURIComponent(id)}`;

export const privateApi = {
  faqs: async (): Promise<AdminApiFaqItem[]> =>
    (await api.get<{ faqs: AdminApiFaqItem[] }>("/api/private/faqs")).faqs,

  /** 新增（默认启用）。 */
  createFaq: (input: AdminApiFaqInput): Promise<AdminApiFaqResult> =>
    api.post<AdminApiFaqResult>("/api/private/faqs", input),

  /** 只传要改的字段。 */
  updateFaq: (
    id: string,
    patch: Partial<AdminApiFaqInput> & { enabled?: boolean },
  ): Promise<AdminApiFaqResult> => api.put<AdminApiFaqResult>(faqPath(id), patch),

  removeFaq: (id: string): Promise<AdminApiFaqResult> =>
    api.del<AdminApiFaqResult>(faqPath(id)),
};
