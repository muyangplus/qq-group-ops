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

/** 私信：读端点的数据源。 */
export interface AdminApiPrivateReaders {
  faqs?: (() => Promise<AdminApiFaqItem[]>) | undefined;
}

/** 私信：写操作（平台超管 240）。 */
export interface AdminApiPrivateWriters {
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
