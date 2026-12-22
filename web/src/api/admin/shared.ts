/** 各业务域共用的响应形状。 */

/**
 * 管理面里一个实体（人 / 群 / 申请）的展示信息。
 *
 * 口径：**选择与交互优先出绑定号（QQ号 / 群号），其次短码，完整官方长码只在「详情」里出现**。
 * `officialId` 同时也是过滤器/写端点要用的值，所以两样都留着。
 */
export interface AdminApiEntityRef {
  kind: "user" | "group" | "request";
  /** 完整官方 id（openid / group_openid / join_request_id）。 */
  officialId: string;
  /** 展示文本：绑定号 → 短码 → 截断后的官方 id。 */
  label: string;
  /** 绑定号（QQ 号 / 群号）。 */
  externalId?: string;
  /** 短码（含 `#`）。 */
  shortCode?: string;
  /** QQ 昵称（只有人有，可能缺）。 */
  nickname?: string;
  /** 头像地址（只有人有，可能缺或加载失败）。 */
  avatarUrl?: string;
}

export interface AdminApiPage<T> {
  total: number;
  page: number;
  pageSize: number;
  items: T[];
}
