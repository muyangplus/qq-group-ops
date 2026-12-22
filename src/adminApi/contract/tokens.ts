import type { AdminApiEntityRef } from "../entityRef.js";

/** 一枚「未用登录令牌」按成员聚合后的一行（`GET /api/tokens`，平台超管 240）。 */
export interface AdminApiTokenItem {
  userId: string;
  /** 展示口径：QQ号 → 短码 → 截断后的 openid（完整 openid 走「详情」）。 */
  user: AdminApiEntityRef;
  /** 该成员手上还有几张**未用且未过期**的登录令牌。 */
  count: number;
  /** 最早一张的签发时间（ISO）。 */
  createdAt: string;
  /** 最晚一张的到期时间（ISO）。 */
  expiresAt: string;
}

export interface AdminApiTokensView {
  /** 未用且未过期的登录令牌总数（与 `/api/status` 的 `activeTokens` 同口径）。 */
  total: number;
  items: AdminApiTokenItem[];
  /**
   * `.env`（`ADMIN_API_TOKENS`）里配的**机器令牌**：只报把数与 scope，**不回传密钥** ——
   * 与配置页「密钥类只回配没配」同一口径；它们不落库，所以「吊销」要登服务器改 `.env`。
   */
  machine: Array<{ scopes: string[]; expiresAt?: string | undefined }>;
}

/** 吊销未用登录令牌的结果（`POST /api/tokens/revoke`，平台超管 240）。 */
export interface AdminApiTokenRevokeResult {
  userId: string;
  user: AdminApiEntityRef;
  /** 作废了几张（0 = 本来就没有未用的登录令牌）；两种情况都写审计。 */
  revoked: number;
  message: string;
}

/** 登录令牌：读端点的数据源。 */
export interface AdminApiTokensReaders {
  /**
   * 登录令牌只读（`GET /api/tokens`，平台超管 240）：**谁手上还有未用的登录链接**。
   *
   * 只按成员聚合（张数 + 最早签发 / 最晚到期），**不回传任何哈希或明文**；
   * 只读巡检模式也装配（读的是同一张表）。
   */
  tokens?: (() => Promise<{ total: number; items: AdminApiTokenItem[] }>) | undefined;
}

/** 登录令牌：写操作。 */
export interface AdminApiTokensWriters {
  /**
   * 立刻作废某个成员手上**全部未用**的登录令牌（平台超管 240）。
   *
   * 用途：`/admin login` 的链接发错了人 —— 不必等 TTL 到期。
   * 只作用于未兑换的登录令牌；已兑换出来的会话是签名 cookie，不受影响（会在回执里写明）。
   */
  revokeTokens(input: {
    userId: string;
    actorId: string;
  }): Promise<AdminApiTokenRevokeResult>;
}
