import type {
  FeedbackDecision,
  FeedbackKind,
  FeedbackStatus,
} from "../../modules/feedback/feedback.js";
import type { AdminApiEntityRef } from "../entityRef.js";

/** 一条举报或意见（`GET /api/feedback`，本群审核员 120）。 */
export interface AdminApiFeedbackItem {
  /** 编号（含 `#`）。 */
  code: string;
  groupId: string;
  group: AdminApiEntityRef;
  kind: FeedbackKind;
  /** 空串 = 已按本人要求删除。 */
  content: string;
  /** 被举报的 QQ 号，提交人自己填的；没填时缺省。 */
  targetQq?: string | undefined;
  /** 这个 QQ 号绑定的人；没绑定过时缺省。 */
  target?: AdminApiEntityRef | undefined;
  /** 提交人：看的人是本群群管理员（130）以上才有。 */
  submitter?: AdminApiEntityRef | undefined;
  status: FeedbackStatus;
  handler?: AdminApiEntityRef | undefined;
  note: string;
  createdAt: string;
  handledAt?: string | undefined;
}

export interface AdminApiFeedbackView {
  items: AdminApiFeedbackItem[];
  pendingCount: number;
  /** 打开了举报和意见箱的群（只含看得到的群）。 */
  enabledGroups: string[];
}

/** 举报和意见：读端点的数据源。 */
export interface AdminApiFeedbackReaders {
  feedback?:
    | ((options: {
        group: string | undefined;
        status: string | undefined;
        /** 看的人；机器令牌没有对应的人，传 `undefined` 看全部。 */
        viewerId: string | undefined;
      }) => Promise<AdminApiFeedbackView>)
    | undefined;
}

/** 举报和意见：写操作。 */
export interface AdminApiFeedbackWriters {
  /** 标记处理结果并私信提交人（本群 120）；针对本人的那一条按不存在处理。 */
  decideFeedback(input: {
    code: string;
    decision: FeedbackDecision;
    note?: string | undefined;
    actorId: string;
  }): Promise<{ ok: boolean; message: string; feedback: AdminApiFeedbackItem }>;
  /** 开关（本群 130）。 */
  setFeedbackBox(input: {
    groupId: string;
    enabled: boolean;
    actorId: string;
  }): Promise<{ ok: boolean; message: string; enabled: boolean }>;
}
