import type { AdminApiEntityRef } from "../entityRef.js";
import type { AdminApiRange, AdminApiSlice } from "./common.js";

export interface AdminApiNotifyTopic {
  topic: string;
  label: string;
  /** 一句话说明这个话题什么时候推（来自 `NOTIFY_TOPIC_META`，与机器人卡片同一份文案）。 */
  hint: string;
  /** 全局默认门槛（实际门槛可能被 `__default__.notifyTopicLevels` 覆盖）。 */
  defaultLevel: number;
  /** **当前生效**门槛（`/notify level` 改的就是它）。 */
  level: number;
  /** 订「全部群」的人数。 */
  allScope: number;
  /** 按具体群订阅的行数（同一人可订多个群）。 */
  groupScopes: number;
}

/** 通知投递记录的一条（`/api/notify/deliveries`，P1 只读）。 */
export interface AdminApiDeliveryItem {
  groupId: string;
  group: AdminApiEntityRef;
  /** 通知请求 id（一次通知一行）。 */
  requestId: string;
  /** 收件人 openid；展示用 `recipient`。 */
  userId: string;
  recipient: AdminApiEntityRef;
  status: string;
  /** 降级 / 失败说明（`text_fallback` 或错误信息）。 */
  detail: string;
  createdAt: string;
}

export interface AdminApiDeliveriesView {
  total: number;
  page: number;
  pageSize: number;
  items: AdminApiDeliveryItem[];
  /** 按状态汇总（一眼看「失败多少」）。 */
  counts: Array<{ status: string; count: number }>;
}

/** 「订阅关系」只读视图里的一行（`GET /api/notify/subscriptions`，平台超管 240）。 */
export interface AdminApiNotifySubscriptionItem {
  userId: string;
  user: AdminApiEntityRef;
  topic: string;
  topicLabel: string;
  /** `all` = 「我担任审核员的所有群」（`__all__`）；`group` = 某个具体群。 */
  scope: "all" | "group";
  groupId?: string | undefined;
  group?: AdminApiEntityRef | undefined;
  /**
   * 现在的角色还够不够这个门槛：**订阅了也可能收不到**
   * （判据与推送同一份：`NotificationService.checkTopicReach`）。
   */
  eligible: boolean;
  /** 不够门槛时的人话原因（例如「订阅『全部群』的活动通知需要先绑定 QQ 号」）；够的话是空串。 */
  reason: string;
}

export interface AdminApiNotifySubscriptionsView {
  items: AdminApiNotifySubscriptionItem[];
  total: number;
  /** 每个话题的订阅计数（订「全部群」的人数 / 按群的条数），与 `/api/notify/topics` 同一口径。 */
  counts: AdminApiNotifyTopic[];
}

/** 通知话题门槛的写结果（P2 写）。 */
export interface AdminApiNotifyLevelResult {
  /** 改完之后**全部**话题的当前状态（与只读视图同一形状，界面直接整体替换）。 */
  topics: AdminApiNotifyTopic[];
  /** 人话摘要（改了哪个、从多少到多少）。 */
  message: string;
}

/** 「给自己发测试卡」的结果。 */
export interface AdminApiNotifyTestResult {
  ok: boolean;
  message: string;
}

/** 通知话题、订阅与投递：读端点的数据源。 */
export interface AdminApiNotifyReaders {
  /** 通知话题：默认门槛 + 订阅人数（订「全部群」与按群订阅分开）。 */
  notifyTopics(): Promise<AdminApiNotifyTopic[]>;
  deliveries?:
    | ((options: {
        group?: string | undefined;
        status?: string | undefined;
      }) => Promise<AdminApiDeliveryItem[]>)
    | undefined;
  /** 投递记录的一页 + 全部符合条件记录的状态计数；没提供时由路由对 `deliveries` 的结果切页。 */
  deliveryPage?:
    | ((
        options: { group?: string | undefined; status?: string | undefined },
        range: AdminApiRange,
      ) => Promise<
        AdminApiSlice<AdminApiDeliveryItem> &
          Pick<AdminApiDeliveriesView, "counts">
      >)
    | undefined;
  /**
   * 订阅关系只读（`GET /api/notify/subscriptions`，平台超管 240）：
   * 谁订了哪些话题、订的是哪个范围、**现在的角色还够不够门槛**。
   *
   * 订阅是个人偏好，这里只读；服务端回全量再由 HTTP 层分页。
   */
  notifySubscriptions?:
    | ((options: {
        topic?: string | undefined;
        group?: string | undefined;
        userId?: string | undefined;
        ineligibleOnly?: boolean | undefined;
      }) => Promise<AdminApiNotifySubscriptionsView>)
    | undefined;
}

/** 通知话题、订阅与投递：写操作。 */
export interface AdminApiNotifyWriters {
  /**
   * 改话题门槛（平台超管 240；与指令层 `/notify level <话题> <数值>` 同一份存储）。
   *
   * 门槛是**全局一套**，改一次所有群生效 —— 这是它必须 240 的原因。
   */
  setNotifyLevel(input: {
    topic: string;
    level: number;
    actorId: string;
  }): Promise<AdminApiNotifyLevelResult>;
  /** 所有话题门槛恢复默认（平台超管 240）。 */
  resetNotifyLevels(actorId: string): Promise<AdminApiNotifyLevelResult>;
  /** 给自己发一张测试卡（自助；测的是私聊推送通道，不依赖具体群）。 */
  sendNotifyTest(input: {
    userId: string;
    groupId?: string | undefined;
  }): Promise<AdminApiNotifyTestResult>;
}
