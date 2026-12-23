import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import type { Logger } from "../../kernel/logger.js";
import {
  machineTokenAllows,
  type AdminApiConfig,
  type AdminApiHotConfig,
} from "../config.js";
import type { AdminApiReadAccess } from "../contract/index.js";
import { LOGIN_ACCESS_REVOKED, mayUseAdminApi } from "../loginAccess.js";
import type { WindowRateLimiter } from "../rateLimit.js";
import { requiredScopeFor } from "../scopes.js";
import type { AdminSession, SessionStore } from "../session.js";
import {
  ADMIN_SESSION_COOKIE,
  findMachineToken,
  readBearerToken,
  readCookie,
} from "./credentials.js";
import { errorBody } from "./request.js";

declare module "fastify" {
  interface FastifyRequest {
    /** 通过会话鉴权后挂上的会话（`preHandler` 里注入）。 */
    adminSession?: AdminSession | undefined;
    /** 会话账号**这一次请求时**的权限范围（每次现取，撤权立即生效）。 */
    adminAccess?: AdminApiReadAccess | undefined;
    /** 通过机器令牌鉴权时挂上的 scope（E1-e）。 */
    adminMachineScopes?: readonly string[] | undefined;
    /** 通过机器令牌鉴权时的审计 actor（`machine:<前缀>`，不暴露完整令牌）。 */
    adminMachineActor?: string | undefined;
  }
}

export interface AuthenticationOptions {
  config: AdminApiConfig;
  sessions: SessionStore;
  limiter: WindowRateLimiter;
  hotConfig: () => AdminApiHotConfig;
  readAccessOf?: ((userId: string) => Promise<AdminApiReadAccess>) | undefined;
  now: () => Date;
  log: Logger;
}

/**
 * 统一鉴权：会话 cookie 优先，其次机器令牌（`Authorization: Bearer`，E1-e）。
 *
 * 只守**我们自己的接口**。公开端点与其它路径（`/`、`/login`、静态资源…）直接放过，
 * 由各自的处理器或 404 处理器负责。
 */
export function registerAuthentication(
  app: FastifyInstance,
  options: AuthenticationOptions,
): void {
  app.addHook("preHandler", async (request, reply) => {
    const route = routeOf(request);
    if (!isAdminApiRoute(route)) {
      return;
    }
    const session = options.sessions.touch(
      readCookie(request.headers.cookie, ADMIN_SESSION_COOKIE),
    );
    return session
      ? authenticateSession(options, request, reply, session)
      : authenticateMachine(options, request, reply, route);
  });
}

/** 会话：限流 + 写操作的 CSRF 头 + 现在还有没有权限用后台。 */
async function authenticateSession(
  { limiter, sessions, hotConfig, readAccessOf, log }: AuthenticationOptions,
  request: FastifyRequest,
  reply: FastifyReply,
  session: AdminSession,
): Promise<FastifyReply | undefined> {
  if (!limiter.allow(session.id)) {
    return rateLimited(reply);
  }
  if (isWriteMethod(request.method) && !hasCsrfHeader(request)) {
    return reply
      .code(403)
      .send(errorBody("csrf", "写操作必须带 X-Admin-Request: 1 请求头。"));
  }
  request.adminSession = session;
  // 退出登录不需要权限：没权限的人也要能退出
  if (readAccessOf === undefined || routeOf(request) === "/auth/logout") {
    return undefined;
  }
  const access = await readAccessOf(session.userId);
  if (!mayUseAdminApi(access, hotConfig().groupLogin)) {
    sessions.destroy(readCookie(request.headers.cookie, ADMIN_SESSION_COOKIE));
    log.info("admin api session dropped: no access left", {
      userId: session.userId,
    });
    return reply.code(401).send(errorBody("access_revoked", LOGIN_ACCESS_REVOKED));
  }
  request.adminAccess = access;
  return undefined;
}

/** 机器令牌：不涉及 cookie，因此不需要 CSRF 头；按端点登记的 scope 判定。 */
function authenticateMachine(
  { config, limiter, now, log }: AuthenticationOptions,
  request: FastifyRequest,
  reply: FastifyReply,
  route: string,
): FastifyReply | undefined {
  const bearer = readBearerToken(request.headers.authorization);
  const machine =
    bearer === undefined
      ? undefined
      : findMachineToken(config.machineTokens, bearer, now());
  if (!machine) {
    return reply
      .code(401)
      .send(
        errorBody("unauthorized", "请先登录：在机器人私信里发送 /admin login。"),
      );
  }
  // 没登记的端点回落到 read / write —— 细粒度 token 因此访问不了没登记的端点（fail-closed）
  const requiredScope = requiredScopeFor(request.method, route);
  if (!machineTokenAllows(machine, requiredScope, now())) {
    log.warn("admin api machine token scope denied", {
      scope: requiredScope,
      route,
    });
    return reply
      .code(403)
      .send(
        errorBody(
          "forbidden",
          `这个机器令牌没有 \`${requiredScope}\` 权限（当前：${machine.scopes.join("|")}）。`,
        ),
      );
  }
  // 限流键与审计 actor 都只用前缀：完整令牌绝不进审计 / 日志 / 数据库
  const prefix = machine.token.slice(0, 8);
  if (!limiter.allow(`token:${prefix}`)) {
    return rateLimited(reply);
  }
  request.adminMachineScopes = machine.scopes;
  request.adminMachineActor = `machine:${prefix}`;
  return undefined;
}

/**
 * 这个路径是不是管理 API 自己的接口（需要鉴权的那部分）。
 *
 * 约定：`/api/*` + `/auth/me` + `/auth/logout`。`/healthz` 与 `/auth/token` 是公开端点；
 * 其余路径一律当作「不是这个服务的」，交给 404 处理器 —— 这样把 `/login` 之类的页面路径
 * 反代到管理 API 时会得到一句诚实的 404，而不是「请先登录」那种误导性的 401。
 */
export function isAdminApiRoute(route: string): boolean {
  return (
    route.startsWith("/api/") ||
    route === "/auth/me" ||
    route === "/auth/logout"
  );
}

/** 命中的路由模板；没命中时是请求路径（不含查询串）。 */
export function routeOf(request: FastifyRequest): string {
  return (request.routeOptions?.url ?? request.url).split("?")[0] ?? "";
}

export function hasCsrfHeader(request: FastifyRequest): boolean {
  return request.headers["x-admin-request"] === "1";
}

export function rateLimited(reply: FastifyReply): FastifyReply {
  return reply
    .code(429)
    .send(errorBody("rate_limited", "请求过于频繁，请稍后再试。"));
}

function isWriteMethod(method: string): boolean {
  return ["POST", "PUT", "PATCH", "DELETE"].includes(method.toUpperCase());
}
