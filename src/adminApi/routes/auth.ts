import type { FastifyInstance } from "fastify";

import type { Logger } from "../../kernel/logger.js";
import type { AdminApiConfig, AdminApiHotConfig } from "../config.js";
import { hasCsrfHeader, rateLimited } from "../http/authentication.js";
import {
  ADMIN_SESSION_COOKIE,
  readCookie,
  sessionCookie,
} from "../http/credentials.js";
import { bodyOf, errorBody, stringOf } from "../http/request.js";
import { LOGIN_ACCESS_REVOKED, mayUseAdminApi } from "../loginAccess.js";
import type { AdminApiRouteContext } from "../http/routeContext.js";
import type { WindowRateLimiter } from "../rateLimit.js";

export interface AuthRouteOptions {
  config: AdminApiConfig;
  hotConfig: () => AdminApiHotConfig;
  exchangeLimiter: WindowRateLimiter;
  now: () => Date;
  log: Logger;
}

/** 健康检查、登录（兑换一次性令牌）、当前账号与登出。 */
export function registerAuthRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
  { config, hotConfig, exchangeLimiter, now, log }: AuthRouteOptions,
): void {
  const { options, sessions } = ctx;

  app.get("/healthz", async () => ({
    ok: true,
    version: options.version ?? "unknown",
    uptimeMs: ctx.uptimeMs(),
    // 构建自证（ADR-0065）：现场不用翻日志就能确认「跑的是哪份产物、哪次构建」。
    distFingerprint: options.distFingerprint ?? "unavailable",
    buildInfoCommit: options.buildInfoCommit ?? "unknown",
    // 包安装器的状态：当前生效版本 / 可回滚到的版本（`vX → vY` 的 `vY`）。
    appliedVersion: options.appliedVersion ?? "unknown",
    rollbackVersion: options.rollbackVersion ?? "",
  }));

  app.post("/auth/token", async (request, reply) => {
    if (!exchangeLimiter.allow(`ip:${request.ip}`)) {
      return rateLimited(reply);
    }
    if (!hasCsrfHeader(request)) {
      return reply
        .code(403)
        .send(errorBody("csrf", "缺少 X-Admin-Request: 1 请求头。"));
    }
    const token = stringOf(bodyOf(request).token) ?? "";
    const userId = await options.tokens.redeem(token, now());
    if (!userId) {
      log.warn("admin api token rejected", { ip: request.ip });
      return reply.code(401).send(
        errorBody(
          "invalid_token",
          "令牌无效、已使用或已过期；请在机器人私信里重新用 /admin login 获取。",
        ),
      );
    }
    const { sessionTtlMs, groupLogin } = hotConfig();
    const access = await options.readAccessOf?.(userId);
    if (access !== undefined && !mayUseAdminApi(access, groupLogin)) {
      log.warn("admin api login denied: no access", { userId, ip: request.ip });
      return reply
        .code(403)
        .send(errorBody("no_access", LOGIN_ACCESS_REVOKED));
    }
    const { cookieValue, session } = sessions.create(userId);
    reply.header(
      "set-cookie",
      sessionCookie(cookieValue, config, Math.floor(sessionTtlMs / 1000)),
    );
    log.info("admin api login", { userId, ip: request.ip });
    return {
      userId: session.userId,
      expiresAt: new Date(session.createdAt + sessionTtlMs).toISOString(),
    };
  });

  app.get("/auth/me", async (request) => {
    const session = request.adminSession;
    const userId = session?.userId ?? null;
    const permissions =
      userId === null ? undefined : await options.permissionsOf?.(userId);
    // 顶栏的展示名：优先 QQ号 → 短码，完整 openid 收进「详情」（E2-f 的统一口径）
    const user = userId === null ? undefined : await options.userRefOf?.(userId);
    return {
      userId,
      expiresAt: new Date(
        (session?.lastSeenAt ?? now().getTime()) + hotConfig().sessionTtlMs,
      ).toISOString(),
      ...(permissions !== undefined ? { permissions } : {}),
      ...(user !== undefined ? { user } : {}),
    };
  });

  app.post("/auth/logout", async (request, reply) => {
    sessions.destroy(readCookie(request.headers.cookie, ADMIN_SESSION_COOKIE));
    reply.header("set-cookie", sessionCookie("", config, 0));
    log.info("admin api logout", { userId: request.adminSession?.userId ?? null });
    return { ok: true };
  });
}
