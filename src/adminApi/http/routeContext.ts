import type { FastifyRequest } from "fastify";

import type { Logger } from "../../kernel/logger.js";
import type { AdminApiWriters } from "../contract/index.js";
import { unavailable } from "../errors.js";
import type { AdminApiServerOptions } from "../serverOptions.js";
import type { SessionStore } from "../session.js";
import { ReadScope } from "./readScope.js";

/** 各业务域路由共用的上下文：数据源 + 鉴权结果。 */
export interface AdminApiRouteContext {
  readonly options: AdminApiServerOptions;
  readonly sessions: SessionStore;
  readonly uptimeMs: () => number;
  /** 写操作入口；只读巡检模式没有装配 → 503。 */
  writers(): AdminApiWriters;
  /** 审计 actor：会话用户；机器令牌用 `machine:<前缀>`（完整令牌不进日志 / 数据库）。 */
  actorOf(request: FastifyRequest): string;
  /** 本次请求的只读范围（每次现取权限画像）。 */
  readScope(request: FastifyRequest): Promise<ReadScope>;
}

export function createRouteContext(input: {
  options: AdminApiServerOptions;
  sessions: SessionStore;
  uptimeMs: () => number;
  log: Logger;
}): AdminApiRouteContext {
  const { options, sessions, uptimeMs, log } = input;

  const actorOf = (request: FastifyRequest): string =>
    request.adminSession?.userId ?? request.adminMachineActor ?? "unknown";

  return {
    options,
    sessions,
    uptimeMs,
    actorOf,
    writers: () =>
      requireSource(options.writers, "写端点未装配（只读巡检模式）。"),
    readScope: async (request) => {
      const userId = request.adminSession?.userId;
      const access =
        request.adminMachineScopes === undefined && userId
          ? await options.readAccessOf?.(userId)
          : undefined;
      return new ReadScope(access, ({ reason, groupId }) => {
        const actorId = actorOf(request);
        const route = `GET ${request.routeOptions.url ?? request.url}`;
        log.warn("admin api read denied", { actorId, route, reason, groupId });
        options.auditDenied?.({ actorId, route, reason, groupId });
      });
    },
  };
}

/** 本进程没装配这个数据源时回 503，并说明原因。 */
export function requireSource<T>(source: T | undefined, message: string): T {
  if (source === undefined) {
    throw unavailable(message);
  }
  return source;
}
