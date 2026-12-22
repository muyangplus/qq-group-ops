import { timingSafeEqual } from "node:crypto";

import {
  machineTokenUsable,
  type AdminApiConfig,
  type AdminApiMachineToken,
} from "../config.js";

export const ADMIN_SESSION_COOKIE = "admin_session";

/** 从 `Cookie` 请求头里取一个值。 */
export function readCookie(
  header: string | undefined,
  name: string,
): string | undefined {
  if (!header) {
    return undefined;
  }
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) {
      continue;
    }
    if (part.slice(0, index).trim() === name) {
      return part.slice(index + 1).trim();
    }
  }
  return undefined;
}

/** 从 `Authorization: Bearer <token>` 里取令牌。 */
export function readBearerToken(header: string | undefined): string | undefined {
  if (!header) {
    return undefined;
  }
  const match = /^Bearer\s+(.+)$/iu.exec(header.trim());
  return match?.[1]?.trim() || undefined;
}

/** 用常量时间比较找出匹配的机器令牌（避免按字符提前返回的时序差异）。 */
export function findMachineToken(
  tokens: readonly AdminApiMachineToken[],
  candidate: string,
  now: Date = new Date(),
): AdminApiMachineToken | undefined {
  let matched: AdminApiMachineToken | undefined;
  for (const token of tokens) {
    // 只比令牌本身与有效期：scope 是**这个请求**能不能过的事，
    // 细粒度 token 不满足粗粒度 read/write，不能因此被当成「令牌不存在」（会变成 401）。
    if (machineTokenUsable(token, now) && tokensEqual(token.token, candidate)) {
      matched = token;
    }
  }
  return matched;
}

function tokensEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * 会话 cookie 的 `Set-Cookie`（`maxAgeSeconds = 0` 表示清 cookie / 登出）。
 *
 * `maxAgeSeconds` 缺省时取 `config.sessionTtlMs`（内置默认）；调用方要传**热配置**的当前值
 * （`hotConfig().sessionTtlMs`），否则 cookie 的 Max-Age 会跟会话判定的 TTL 不一致。
 */
export function sessionCookie(
  value: string,
  config: AdminApiConfig,
  maxAgeSeconds = Math.floor(config.sessionTtlMs / 1000),
): string {
  const parts = [
    `${ADMIN_SESSION_COOKIE}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (config.cookieSecure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}
