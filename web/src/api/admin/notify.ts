import type { AdminApiEntityRef } from "@/api/admin/shared";
import { api } from "@/api/client";
import { query } from "@/api/query";

/** 通知：话题门槛、订阅关系、测试推送、投递记录。 */

/** 通知话题（`/api/notify/topics`）：默认 / 当前门槛与订阅计数。 */
export interface AdminApiNotifyTopic {
  topic: string;
  label: string;
  /** 一句话说明这个话题什么时候推（与机器人卡片同一份文案）。 */
  hint: string;
  /** 全局默认门槛。 */
  defaultLevel: number;
  /** **当前生效**门槛（`/notify level` 改的就是它）。 */
  level: number;
  allScope: number;
  groupScopes: number;
}

/** 改门槛 / 恢复默认的返回：人话摘要 + 全部话题的新状态（界面整体替换）。 */
export interface AdminApiNotifyLevelResult {
  topics: AdminApiNotifyTopic[];
  message: string;
}

export interface AdminApiNotifyTestResult {
  ok: boolean;
  message: string;
}

/** 订阅关系只读的一行（`GET /api/notify/subscriptions`，平台超管 240）。 */
export interface AdminApiNotifySubscriptionItem {
  userId: string;
  /** 展示口径：QQ号 → 短码 → 截断后的 openid（完整 id 在「详情」）。 */
  user: AdminApiEntityRef;
  topic: string;
  topicLabel: string;
  /** `all` = 「我担任审核员的所有群」；`group` = 某个具体群。 */
  scope: "all" | "group";
  groupId?: string;
  group?: AdminApiEntityRef;
  /** 现在的角色还够不够这个门槛：**订阅了也可能收不到**。 */
  eligible: boolean;
  /** 不够门槛时的人话原因（够的话空串）。 */
  reason: string;
}

export interface AdminApiNotifySubscriptionsView {
  /** 每个话题的订阅计数（与话题表那一列同一口径）。 */
  counts: AdminApiNotifyTopic[];
  total: number;
  page: number;
  pageSize: number;
  items: AdminApiNotifySubscriptionItem[];
}

/** 通知投递记录（`/api/notify/deliveries`，只读）。 */
export interface AdminApiDeliveryItem {
  groupId: string;
  group: AdminApiEntityRef;
  requestId: string;
  userId: string;
  recipient: AdminApiEntityRef;
  status: string;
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

export const notifyApi = {
  /** 通知话题（只读）：当前门槛 + 订阅计数 + 说明文案。 */
  notifyTopics: async (): Promise<AdminApiNotifyTopic[]> =>
    // 服务端回的是 `{ topics: [...] }`（与 `/api/aliases` 同一形状），这里拆包给页面用；
    // 以前直接当数组用，页面表格永远是空的。
    (await api.get<{ topics: AdminApiNotifyTopic[] }>("/api/notify/topics"))
      .topics,

  /** 改某个话题的门槛（平台超管 240；与 `/notify level` 同一份存储）。 */
  setNotifyLevel: (
    topic: string,
    level: number,
  ): Promise<{ ok: boolean } & AdminApiNotifyLevelResult> =>
    api.put<{ ok: boolean } & AdminApiNotifyLevelResult>("/api/notify/levels", {
      topic,
      level,
    }),

  /** 所有话题门槛恢复默认（平台超管 240）。 */
  resetNotifyLevels: (): Promise<{ ok: boolean } & AdminApiNotifyLevelResult> =>
    api.post<{ ok: boolean } & AdminApiNotifyLevelResult>(
      "/api/notify/levels/reset",
    ),

  /**
   * 订阅关系只读（平台超管 240）：谁订了哪些话题、订的哪个范围、**现在够不够门槛**。
   *
   * `ineligible` = 只看「订了但当前收不到」的行（订阅后角色掉了 / 活动通知没绑 QQ 号）——
   * 这是「我说了怎么没通知」最直接的答案。
   */
  notifySubscriptions: (
    params: {
      topic?: string | undefined;
      group?: string | undefined;
      user?: string | undefined;
      ineligible?: boolean | undefined;
      page?: number | undefined;
      pageSize?: number | undefined;
    } = {},
  ): Promise<AdminApiNotifySubscriptionsView> =>
    api.get<AdminApiNotifySubscriptionsView>(
      `/api/notify/subscriptions${query({
        topic: params.topic,
        group: params.group,
        user: params.user,
        ineligible: params.ineligible === true ? 1 : undefined,
        page: params.page,
        pageSize: params.pageSize,
      })}`,
    ),

  /** 给自己发一张测试卡（自助；测私聊推送通道是否通）。 */
  sendNotifyTest: (
    group?: string,
  ): Promise<{ ok: boolean; result: AdminApiNotifyTestResult }> =>
    api.post("/api/notify/test", group === undefined ? {} : { group }),

  /** 通知投递记录（只读）。 */
  deliveries: (params: {
    page?: number | undefined;
    pageSize?: number | undefined;
    group?: string | undefined;
    status?: string | undefined;
  } = {}): Promise<AdminApiDeliveriesView> =>
    api.get<AdminApiDeliveriesView>(`/api/notify/deliveries${query(params)}`),
};
