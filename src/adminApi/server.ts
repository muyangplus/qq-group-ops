import Fastify, { type FastifyInstance } from "fastify";

import { getLogger } from "../kernel/logger.js";
import {
  adminLoginUrl,
  staticAdminApiHotConfig,
  type AdminApiHotConfig,
} from "./config.js";
import { registerAuthentication, routeOf } from "./http/authentication.js";
import { registerFailureHandlers } from "./http/failures.js";
import { createRouteContext } from "./http/routeContext.js";
import { WindowRateLimiter } from "./rateLimit.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerApiRoutes } from "./routes/index.js";
import type { AdminApiServerOptions } from "./serverOptions.js";
import { SessionStore } from "./session.js";
import { registerWebUi } from "./webUi.js";

export type * from "./contract/index.js";
export { isAdminApiRoute } from "./http/authentication.js";
export {
  ADMIN_SESSION_COOKIE,
  findMachineToken,
  readBearerToken,
  readCookie,
  sessionCookie,
} from "./http/credentials.js";
export type { AdminApiServerOptions } from "./serverOptions.js";

/** 兑换端点按 IP 的限流（防探测；比会话限流更严）。 */
export const TOKEN_EXCHANGE_PER_MINUTE = 10;

export interface AdminApiServer {
  app: FastifyInstance;
  sessions: SessionStore;
  limiter: WindowRateLimiter;
  /** 拼登录链接（`PUBLIC_BASE_URL` 未配置时 undefined，只给令牌）。 */
  loginUrl: (token: string) => string | undefined;
}

/**
 * 管理 API 的 HTTP 层（E1-a，认证方案 B2）：把鉴权、各业务域路由、静态前台与错误处理装到一起。
 *
 * 公开端点只有两个：`GET /healthz` 与 `POST /auth/token`（兑换一次性令牌），
 * 其余一律要求会话 cookie 或机器令牌；会话的写操作额外要求 `X-Admin-Request: 1`（CSRF）。
 * 日志只记方法 / 路由 / 状态 / 耗时 / actor，**不记 cookie 与令牌**。
 */
export function buildAdminApiServer(options: AdminApiServerOptions): AdminApiServer {
  const log = options.logger ?? getLogger("admin-api");
  const { config } = options;
  // 会话 TTL / 令牌 TTL / 限流是**热改项**（ADR-0066）：读点每次都用这个取值函数，
  // 不传时退回 `config` 里的内置默认（单测 / 直接构造 server）。
  const hotConfig: () => AdminApiHotConfig =
    options.hotConfig ?? (() => staticAdminApiHotConfig(config));
  const sessions =
    options.sessions ??
    new SessionStore({
      secret: config.sessionSecret,
      ttlMs: () => hotConfig().sessionTtlMs,
    });
  const limiter =
    options.limiter ??
    new WindowRateLimiter({ limitPerWindow: () => hotConfig().rateLimitPerMinute });
  const exchangeLimiter =
    options.exchangeLimiter ??
    new WindowRateLimiter({ limitPerWindow: TOKEN_EXCHANGE_PER_MINUTE });
  const now = options.now ?? (() => new Date());
  const startedAt = Date.now();

  const app = Fastify({
    logger: false,
    // 路由级日志由下面的 onResponse 统一打（Fastify 自带的会打全量请求体）
    disableRequestLogging: true,
    // 反代后面才拿得到真实 IP；默认部署本来就在 127.0.0.1，trustProxy 只影响 IP 判定
    trustProxy: true,
  });

  app.addHook("onResponse", async (request, reply) => {
    log.info("admin api request", {
      method: request.method,
      route: routeOf(request),
      status: reply.statusCode,
      ms: Math.round(reply.elapsedTime),
      actor: request.adminSession?.userId ?? null,
    });
  });
  registerAuthentication(app, {
    config,
    sessions,
    limiter,
    hotConfig,
    readAccessOf: options.readAccessOf,
    now,
    log,
  });

  const ctx = createRouteContext({
    options,
    sessions,
    uptimeMs: () => options.uptimeMs?.() ?? Date.now() - startedAt,
    log,
  });
  registerAuthRoutes(app, ctx, { config, hotConfig, exchangeLimiter, now, log });
  registerApiRoutes(app, ctx);

  // 管理前台静态资源（E2-e）：默认 `web/dist`（目录不存在就跳过）。
  // 挂在接口之后：静态处理器只兜「不是接口」的路径。
  const webRoot = options.webRoot?.trim();
  if (webRoot) {
    registerWebUi(app, { root: webRoot, logger: log });
  }
  registerFailureHandlers(app, log);

  return {
    app,
    sessions,
    limiter,
    loginUrl: (token: string) => adminLoginUrl(config, token),
  };
}
