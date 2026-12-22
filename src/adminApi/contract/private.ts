import type { AdminApiEntityRef } from "../entityRef.js";

/** 一条私信常见问答（平台超管 240）。 */
export interface AdminApiFaqItem {
  id: string;
  question: string;
  keywords: string[];
  answer: string;
  enabled: boolean;
  updatedBy: AdminApiEntityRef;
  updatedAt: string;
}

/** 问答写回执：带回整份列表，界面直接替换。 */
export interface AdminApiFaqResult {
  ok: boolean;
  message: string;
  faqs: AdminApiFaqItem[];
}

/** 菜单里的一项；`items` 有值时点开是子菜单。 */
export interface AdminApiPrivateMenuItem {
  name: string;
  /** 点了之后填进输入框的文字，或打开的链接。 */
  action?: string | undefined;
  items?: AdminApiPrivateMenuItem[] | undefined;
}

/** 私信菜单的现状（实时读 QQ）。 */
export interface AdminApiPrivateMenu {
  /** `off` 没有菜单、`on` 已启用、`outdated` 启用的是旧版、`other` 是别处配的菜单。 */
  state: "off" | "on" | "outdated" | "other";
  /** QQ 上现在的菜单。 */
  current: AdminApiPrivateMenuItem[];
  /** 启用后会显示的菜单。 */
  ours: AdminApiPrivateMenuItem[];
  /** 停用时会恢复启用前的菜单；`false` = 停用后没有菜单。 */
  restores: boolean;
}

export interface AdminApiPrivateMenuResult {
  ok: boolean;
  message: string;
  menu: AdminApiPrivateMenu;
}

/** 私信：读端点的数据源。 */
export interface AdminApiPrivateReaders {
  privateMenu?: (() => Promise<AdminApiPrivateMenu>) | undefined;
  faqs?: (() => Promise<AdminApiFaqItem[]>) | undefined;
}

/** 私信：写操作（平台超管 240）。 */
export interface AdminApiPrivateWriters {
  /** 启用或更新菜单；QQ 上有别处配的菜单时要 `replace`，否则 409。 */
  enablePrivateMenu(input: {
    replace: boolean;
    actorId: string;
  }): Promise<AdminApiPrivateMenuResult>;
  disablePrivateMenu(input: {
    actorId: string;
  }): Promise<AdminApiPrivateMenuResult>;
  createFaq(input: {
    question: string;
    keywords: string[];
    answer: string;
    enabled: boolean;
    actorId: string;
  }): Promise<AdminApiFaqResult>;
  /** 只改传了的字段。 */
  updateFaq(input: {
    id: string;
    question?: string | undefined;
    keywords?: string[] | undefined;
    answer?: string | undefined;
    enabled?: boolean | undefined;
    actorId: string;
  }): Promise<AdminApiFaqResult>;
  removeFaq(input: { id: string; actorId: string }): Promise<AdminApiFaqResult>;
}
