import type { AdminApiEntityRef } from "../entityRef.js";
import type { AdminApiCsvExport } from "./common.js";

export interface AdminApiActivityItem {
  activityId: string;
  /** 活动短码（展示用）。 */
  code: string;
  title: string;
  /** 内部群 id（过滤器用的就是它）；展示请用 `group`。 */
  groupId: string;
  status: string;
  capacity?: number | undefined;
  registered: number;
  /** 候补人数（取消活动时和已报名的人一起通知）。 */
  waitlisted: number;
  createdAt: string;
  group: AdminApiEntityRef;
  /** 已绑定的**发布 / 广播**目标群（`open` 时往这些群发卡）。 */
  boundGroups: AdminApiEntityRef[];
  /** 报名截止时间（ISO）；没设就不带。 */
  closeAt?: string | undefined;
  /** 活动开始时间（ISO）；没填就不带。 */
  startAt?: string | undefined;
  /** 开始前多少分钟私信已报名的人；不提醒就不带。 */
  remindBeforeMinutes?: number | undefined;
  /** 报名附加问题（写法同 `/activity set questions`）；没有就不带。 */
  questions?: string | undefined;
  /** 开放报名并发卡片时，是否还要在群里 @全体成员（受总开关和每天 1 次限制）。 */
  mentionAll: boolean;
}

/** 活动状态写动作。 */
export type AdminApiActivityAction = "open" | "close" | "cancel";

/** 改状态时要不要对外发消息；缺省都不发。 */
export interface AdminApiActivityStatusOptions {
  /** 只对 `open` 有效：往发布群发活动卡片。 */
  sendCards?: boolean | undefined;
  /** 只对 `cancel` 有效：私信已报名和候补的人。 */
  notify?: boolean | undefined;
}

/** 活动状态变更回执。 */
export interface AdminApiActivityResult {
  activityId: string;
  code: string;
  groupId: string;
  status: string;
  message: string;
  /** 开放时要求发卡片才有：各发布群的发送结果。 */
  delivery?:
    | { sent: AdminApiEntityRef[]; failed: AdminApiEntityRef[] }
    | undefined;
}

/** 活动创建 / 绑定群的结果（P2 写）。 */
export interface AdminApiActivityBindResult {
  activity: AdminApiActivityItem;
  /** 变更之后仍然绑定的群（界面直接替换）。 */
  boundGroups: AdminApiEntityRef[];
  message: string;
}

/** 活动分享链接：对方打开后加机器人为好友，随后收到活动卡。 */
export interface AdminApiActivityShareResult {
  code: string;
  title: string;
  /** 活动现在的状态；没开放报名时，扫码的人收到的是说明而不是活动卡。 */
  status: string;
  url: string;
}

/** 活动字段修改的结果（P2 写）：带回「改哪个字段、旧值 → 新值」的人话摘要。 */
export interface AdminApiActivityUpdateResult {
  activity: AdminApiActivityItem;
  /** 本次请求用的原始字段名（回执里显示的就是它）。 */
  field: string;
  /** 规范字段名 + 中文名（界面显示 / 审计用）。 */
  fieldLabel: string;
  /** 改动前的人话值。 */
  before: string;
  /** 改动后的人话值。 */
  after: string;
  message: string;
}

/** 活动：读端点的数据源。 */
export interface AdminApiActivitiesReaders {
  /** 活动列表（含报名人数；群卡片广播目标在机器人侧管理）。 */
  activities(): Promise<AdminApiActivityItem[]>;
}

/** 活动：写操作。 */
export interface AdminApiActivitiesWriters {
  setActivityStatus(
    code: string,
    action: AdminApiActivityAction,
    actorId: string,
    options?: AdminApiActivityStatusOptions,
  ): Promise<AdminApiActivityResult>;
  exportActivityCsv(
    code: string,
    actorId: string,
    options: { full: boolean },
  ): Promise<AdminApiCsvExport>;
  /**
   * 新建活动（本群群管理员 130）：只建**草稿**，与 `/activity create <标题>` 一致 ——
   * 绑定发布群之后再用 `open` 广播。
   */
  createActivity(input: {
    groupId: string;
    title: string;
    actorId: string;
  }): Promise<AdminApiActivityBindResult>;
  /** 复制成新草稿（归属群 130）：不带报名、候补和时间；`title` 不传就沿用。 */
  copyActivity(input: {
    code: string;
    title?: string | undefined;
    actorId: string;
  }): Promise<AdminApiActivityBindResult>;
  /** 向 QQ 要一条分享链接（归属群 130）；二维码由网页画。 */
  shareActivity(input: {
    code: string;
    actorId: string;
  }): Promise<AdminApiActivityShareResult>;
  /**
   * 改活动字段（本群 130）：`field` / `value` 的写法与 `/activity set <短码> <字段> <值>`
   * **完全一致**（同一套解析），所以「名额调小到满员要广播」「改完私信已报名 / 候补者」
   * 这些连带效果也一样。
   */
  updateActivity(input: {
    code: string;
    field: string;
    value: string;
    actorId: string;
  }): Promise<AdminApiActivityUpdateResult>;
  /** 绑定 / 解绑发布群（与 `/activity bind|unbind` 同一服务方法）。 */
  bindActivityGroup(input: {
    code: string;
    groupId: string;
    actorId: string;
  }): Promise<AdminApiActivityBindResult>;
  unbindActivityGroup(input: {
    code: string;
    groupId: string;
    actorId: string;
  }): Promise<AdminApiActivityBindResult>;
}
