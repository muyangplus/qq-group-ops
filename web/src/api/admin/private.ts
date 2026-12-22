import type { AdminApiEntityRef } from "@/api/admin/shared";
import { api } from "@/api/client";

/** 私信（平台超管 240）：常见问答、菜单。 */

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

/** 菜单里的一项；`items` 有值时点开是子菜单。 */
export interface AdminApiPrivateMenuItem {
  name: string;
  /** 点了之后填进输入框的文字，或打开的链接。 */
  action?: string;
  items?: AdminApiPrivateMenuItem[];
}

export interface AdminApiPrivateMenu {
  /** `off` 没有菜单、`on` 已启用、`outdated` 启用的是旧版、`other` 是别处配的菜单。 */
  state: "off" | "on" | "outdated" | "other";
  current: AdminApiPrivateMenuItem[];
  ours: AdminApiPrivateMenuItem[];
  /** 停用时会恢复启用前的菜单。 */
  restores: boolean;
}

export interface AdminApiPrivateMenuResult {
  ok: boolean;
  message: string;
  menu: AdminApiPrivateMenu;
}

const faqPath = (id: string): string =>
  `/api/private/faqs/${encodeURIComponent(id)}`;

export const privateApi = {
  /** 菜单现状：后端每次都实时问 QQ。 */
  privateMenu: (): Promise<AdminApiPrivateMenu> =>
    api.get<AdminApiPrivateMenu>("/api/private/menu"),

  /** `replace` = 已确认覆盖别处配的菜单。 */
  enablePrivateMenu: (replace: boolean): Promise<AdminApiPrivateMenuResult> =>
    api.post<AdminApiPrivateMenuResult>("/api/private/menu/enable", { replace }),

  disablePrivateMenu: (): Promise<AdminApiPrivateMenuResult> =>
    api.post<AdminApiPrivateMenuResult>("/api/private/menu/disable", {}),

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
