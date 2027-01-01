import type { FastifyInstance } from "fastify";

import type { AdminApiTokensView } from "../contract/index.js";
import { bodyOf, requireText } from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

/** 登录令牌（平台超管 240）。 */
export function registerTokenRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  const { options } = ctx;

  /**
   * 谁手上还有未用的登录令牌（按成员聚合），外加 `.env` 里机器令牌的把数与 scope。
   *
   * **不回传任何哈希或明文**（库里那份哈希是凭证材料），所以没有单张的「列表 id」；
   * 吊销按成员做 ——「发错人」的语义正好是一起作废。
   */
  app.get("/api/tokens", async (request): Promise<AdminApiTokensView> => {
    (await ctx.readScope(request)).requirePlatform();
    const tokens = requireSource(
      options.readers?.tokens,
      "登录令牌仓储不可用（内存模式 / 纯测试）：无法查看令牌列表。",
    );
    return {
      ...(await tokens()),
      // 机器令牌是**进程配置**，不在库里 —— 由 HTTP 层补上，不回传密钥
      machine: options.config.machineTokens.map((token) => ({
        scopes: [...token.scopes],
        ...(token.expiresAt !== undefined
          ? { expiresAt: token.expiresAt.toISOString() }
          : {}),
      })),
    };
  });

  /** 吊销某个成员手上全部未用的登录令牌；已建立的会话不受影响。 */
  app.post("/api/tokens/revoke", async (request) => {
    const writers = ctx.writers();
    const userId = requireText(
      bodyOf(request).user,
      "需要 user（openid / 已绑定的 QQ号 / #短码）。",
    );
    const result = await writers.revokeTokens({
      userId,
      actorId: ctx.actorOf(request),
    });
    return { ok: result.revoked > 0, result };
  });
}
