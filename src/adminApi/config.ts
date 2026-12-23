/**
 * 管理 API 配置（E1-a，认证方案 B2：机器人私信一次性令牌 + 会话 cookie）。
 *
 * 这些是**核心安全项**，只从 `.env` / 环境变量读，**不进 `/config` 热配置**：
 * 会话密钥属于"改了就得重启"的东西，放到运行时可改的面板里只会给自己挖坑。
 *
 * 认证流程（见 docs/ADMIN-API.md §1）：
 * 1. 管理员私信机器人 `/admin login`（或服务器上跑 `pnpm admin:token`）→ 签发**一次性令牌**；
 * 2. 浏览器打开 `PUBLIC_BASE_URL/login?token=…`（或手工粘贴令牌）→ `POST /auth/token` 兑换；
 * 3. 服务端校验令牌（一次性 + TTL + 只存 sha256）→ 种会话 cookie（`HttpOnly` + `SameSite=Strict`）。
 *
 * 因此这里**没有账号与口令**：身份天然是 openid，权限直接复用现有两轴模型（E1-b）。
 */
import { DEFAULT_ADMIN_API_GROUP_LOGIN, DEFAULT_ADMIN_API_RATE_LIMIT_PER_MINUTE, DEFAULT_ADMIN_API_SESSION_TTL_MINUTES, DEFAULT_ADMIN_API_TOKEN_TTL_MINUTES } from "../kernel/config.js";
import type { PlatformSettingsStore } from "../modules/settings/platformSettings.js";
import { describeKnownScopes, isKnownScope } from "./scopes.js";
export interface AdminApiConfig {
  enabled: boolean;
  host: string;
  port: number;
  /** 会话 cookie 的 HMAC 密钥（≥32 字符）。 */
  sessionSecret: string;
  /**
   * 会话滑动过期时间（**内置默认值**）。
   *
   * ⚠️ 真正生效的值由 `PlatformSettingsStore`（热改项 `adminApiSessionTtlMinutes`）决定，
   * 装配时用 `hotConfig` 传进来「用的时候取当前值」；这里只是没有热配置来源时的兜底
   * （单测 / CLI）。见 ADR-0066。
   */
  sessionTtlMs: number;
  /** cookie 是否带 `Secure`（前面挂了 TLS 反代时开）。 */
  cookieSecure: boolean;
  /**
   * 浏览器能访问的管理面地址（例：`https://ops.example.com`）。
   * 用于拼登录链接；本机临时排查可以留空（那就只给"粘贴令牌"的用法）。
   */
  publicBaseUrl: string;
  /**
   * 管理前台静态资源目录（默认 `web/dist`；**显式留空 = 不由机器人托管**，交给 nginx 等）。
   *
   * 目录不存在（没构建 / 没部署前端）时自动跳过，接口行为不受影响。
   */
  webDir: string;
  /** 一次性令牌有效期（**内置默认值**；生效值见热改项 `adminApiTokenTtlMinutes`）。 */
  tokenTtlMs: number;
  /** 额外白名单：留空 = 不额外限制（谁能登录见 `loginAccess.ts`）。 */
  allowedOpenIds: readonly string[];
  /**
   * 机器调用用的长期令牌（E1-e）：`Authorization: Bearer <token>`，
   * 与一次性登录令牌分开——它不种会话、按 `scope` 限定能干什么，给 CI / 脚本用。
   */
  machineTokens: readonly AdminApiMachineToken[];
  /** 全站限流：每个会话每分钟的请求数上限（**内置默认值**；`0` = 不限）。 */
  rateLimitPerMinute: number;
}

export interface AdminApiMachineToken {
  token: string;
  /**
   * 允许的范围（见 `scopes.ts`）：`*` / `read` / `write` 是通配，`read:<域>` / `write:<域>`
   * 按域细分（例：`read:join`、`write:notify`）。
   */
  scopes: readonly string[];
  /** 到期时间（可选；过期即视为不可用）。 */
  expiresAt?: Date | undefined;
}

export const DEFAULT_ADMIN_API_PORT = 8787;
export const DEFAULT_SESSION_TTL_MS =
  DEFAULT_ADMIN_API_SESSION_TTL_MINUTES * 60 * 1000;
export const DEFAULT_TOKEN_TTL_MS =
  DEFAULT_ADMIN_API_TOKEN_TTL_MINUTES * 60 * 1000;
export const DEFAULT_RATE_LIMIT_PER_MINUTE =
  DEFAULT_ADMIN_API_RATE_LIMIT_PER_MINUTE;

/**
 * 管理 API 的热配置（会话 TTL / 令牌 TTL / 限流 / 群管理员能否登录）。
 *
 * 生效值来自 `PlatformSettingsStore`（`/config` 与管理后台都能改，见 ADR-0066）；
 * 装配方传 `() => readAdminApiHotConfig(platform)`，读点**每次用的时候**才取值 ——
 * 于是「改完立即生效、不用重启」。
 */
export interface AdminApiHotConfig {
  sessionTtlMs: number;
  tokenTtlMs: number;
  rateLimitPerMinute: number;
  /** 群管理员、审核员能不能登录后台（`adminApiGroupLogin`，ADR-0093）。 */
  groupLogin: boolean;
}

/** 从平台热配置读出这几项（时长换算成毫秒）。 */
export function readAdminApiHotConfig(
  platform: PlatformSettingsStore,
): AdminApiHotConfig {
  return {
    sessionTtlMs: platform.get("adminApiSessionTtlMinutes") * 60 * 1000,
    tokenTtlMs: platform.get("adminApiTokenTtlMinutes") * 60 * 1000,
    rateLimitPerMinute: platform.get("adminApiRateLimitPerMinute"),
    groupLogin: platform.get("adminApiGroupLogin"),
  };
}

/** 没有热配置来源时的兜底（单测 / 直接构造 server 的场景）。 */
export function staticAdminApiHotConfig(
  config: AdminApiConfig,
): AdminApiHotConfig {
  return {
    sessionTtlMs: config.sessionTtlMs,
    tokenTtlMs: config.tokenTtlMs,
    rateLimitPerMinute: config.rateLimitPerMinute,
    groupLogin: DEFAULT_ADMIN_API_GROUP_LOGIN,
  };
}

/**
 * 读管理 API 的**核心**配置。
 *
 * ⚠️ 会话 TTL / 令牌 TTL / 限流三项是**热改项**（`platform_settings` 表，`/config` 与管理后台
 * 都能改）：这里只给内置默认值，真正生效的值由装配方通过 `hotConfig` 在**用的时候**取
 * （见 `src/app/runtime.ts` 与 ADR-0066）。所以改完立即生效、不用重启。
 */
export function loadAdminApiConfig(env: NodeJS.ProcessEnv = process.env): AdminApiConfig {
  const enabled = parseBoolean(env.ADMIN_API_ENABLED) ?? false;
  const sessionSecret = (env.ADMIN_API_SESSION_SECRET ?? "").trim();
  const config: AdminApiConfig = {
    enabled,
    // 默认只监听本机：要对外必须显式改，并且前面应有 TLS 反代
    host: (env.ADMIN_API_HOST ?? "").trim() || "127.0.0.1",
    port: positiveInt(env.ADMIN_API_PORT, DEFAULT_ADMIN_API_PORT),
    sessionSecret,
    sessionTtlMs: DEFAULT_SESSION_TTL_MS,
    cookieSecure: parseBoolean(env.ADMIN_API_COOKIE_SECURE) ?? false,
    publicBaseUrl: (env.ADMIN_API_PUBLIC_BASE_URL ?? "").trim(),
    // `undefined`（没配过）用默认 `web/dist`；显式写成空串表示「不由机器人托管」
    webDir: env.ADMIN_API_WEB_DIR === undefined ? "web/dist" : env.ADMIN_API_WEB_DIR.trim(),
    tokenTtlMs: DEFAULT_TOKEN_TTL_MS,
    allowedOpenIds: (env.ADMIN_API_ALLOWED_OPENIDS ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0),
    machineTokens: parseMachineTokens(env.ADMIN_API_TOKENS).tokens,
    rateLimitPerMinute: DEFAULT_RATE_LIMIT_PER_MINUTE,
  };

  if (!enabled) {
    return config;
  }
  const problems: string[] = [];
  if (sessionSecret.length < 32) {
    problems.push(
      "ADMIN_API_SESSION_SECRET 至少 32 个字符（生成：`node -e \"console.log(require('crypto').randomBytes(32).toString('base64url'))\"`）",
    );
  }
  problems.push(...parseMachineTokens(env.ADMIN_API_TOKENS).issues);
  if (problems.length > 0) {
    // fail-closed：配置坏了就不启动管理 API，而不是带着半套凭据跑
    throw new Error(`管理 API 配置有问题：\n- ${problems.join("\n- ")}`);
  }
  return config;
}

export interface MachineTokensParseResult {
  tokens: AdminApiMachineToken[];
  issues: string[];
}

/**
 * 解析 `ADMIN_API_TOKENS`：`token:scope1|scope2[@到期ISO时间]`，多个令牌用 `,` 分隔。
 *
 * 例：`ADMIN_API_TOKENS=abcdef0123456789:read,abcdef9876543210:read:audit|write:activity@2027-01-01T00:00:00Z`
 *
 * scope 三档：`*`（全部）/ `read` / `write`（该族全部，**老 token 不变**）/
 * `read:<域>` / `write:<域>`（按域细分，域见 scopes.ts）。令牌长度下限 16（防止有人填
 * `test` 就当凭据用）。
 *
 * 到期时间用 `@` 分隔（scope 自身含冒号，不能再拿第二个冒号切）；旧写法
 * `token:read:2027-01-01T00:00:00Z` 仍然认 —— 仅当第二个冒号后面确实是个 ISO 时间时才当到期。
 */
export function parseMachineTokens(
  value: string | undefined,
): MachineTokensParseResult {
  const tokens: AdminApiMachineToken[] = [];
  const issues: string[] = [];
  for (const raw of (value ?? "").split(",")) {
    const entry = raw.trim();
    if (entry.length === 0) {
      continue;
    }
    const firstSep = entry.indexOf(":");
    const token = (firstSep < 0 ? entry : entry.slice(0, firstSep)).trim();
    const rest = firstSep < 0 ? "" : entry.slice(firstSep + 1);
    const split = splitScopesAndExpiry(rest);
    const scopes = split.scopes
      .split("|")
      .map((scope) => scope.trim())
      .filter((scope) => scope.length > 0);
    const label = `${token.slice(0, 4)}…`;
    if (token.length < 16) {
      issues.push(`机器令牌太短（至少 16 字符）：${label}`);
      continue;
    }
    if (scopes.length === 0) {
      issues.push(
        `机器令牌缺少 scope（${describeKnownScopes()}）：${label}`,
      );
      continue;
    }
    const unknown = scopes.filter((scope) => !isKnownScope(scope));
    if (unknown.length > 0) {
      issues.push(
        `机器令牌有未知 scope：${unknown.join(" / ")}（可用：${describeKnownScopes()}）`,
      );
      continue;
    }
    let expiresAt: Date | undefined;
    if (split.expiry.length > 0) {
      const parsed = new Date(split.expiry);
      if (Number.isNaN(parsed.getTime())) {
        issues.push(`机器令牌的到期时间不是合法 ISO 时间：${split.expiry}`);
        continue;
      }
      expiresAt = parsed;
    }
    tokens.push({
      token,
      scopes,
      ...(expiresAt !== undefined ? { expiresAt } : {}),
    });
  }
  return { tokens, issues };
}

/**
 * 把 `scope1|scope2[@ISO]` 拆成「scope 串 + 到期时间」。
 *
 * - 优先认 `@`（新写法，scope 里可以有冒号）；
 * - 没有 `@` 时兼容旧写法 `read:2027-01-01T00:00:00Z`：只有第二个冒号后面真能解析成日期
 *   才当到期时间，否则整串都是 scope（`read:audit` 这种不能被误切）。
 */
function splitScopesAndExpiry(rest: string): { scopes: string; expiry: string } {
  const atIndex = rest.lastIndexOf("@");
  if (atIndex >= 0) {
    return {
      scopes: rest.slice(0, atIndex),
      expiry: rest.slice(atIndex + 1).trim(),
    };
  }
  const secondSep = rest.indexOf(":");
  if (secondSep >= 0) {
    const tail = rest.slice(secondSep + 1).trim();
    if (tail.length > 0 && !Number.isNaN(new Date(tail).getTime())) {
      return { scopes: rest.slice(0, secondSep), expiry: tail };
    }
  }
  return { scopes: rest, expiry: "" };
}

/**
 * 令牌本身是否还在有效期（与 scope 无关）。
 *
 * 机器令牌的查找不能按 scope 过滤：细粒度 token（如 `read:join`）不满足粗粒度 `read`，
 * 按 scope 找会导致它「看起来不存在」（401 而不是 403），排查时非常费解。
 */
export function machineTokenUsable(
  token: AdminApiMachineToken,
  now: Date = new Date(),
): boolean {
  return token.expiresAt === undefined || token.expiresAt.getTime() > now.getTime();
}

/**
 * 机器令牌是否允许某个 scope。
 *
 * `*` 全放；`read` / `write` 放行该族的细粒度 scope（老 token 行为不变）；
 * 其余做精确匹配 —— 细粒度 token **不会**因为「有个冒号前缀」就顺带拿到别的域。
 */
export function machineTokenAllows(
  token: AdminApiMachineToken,
  scope: string,
  now: Date = new Date(),
): boolean {
  if (!machineTokenUsable(token, now)) {
    return false;
  }
  if (token.scopes.includes("*") || token.scopes.includes(scope)) {
    return true;
  }
  const family = scope.split(":")[0] ?? "";
  return (family === "read" || family === "write") && token.scopes.includes(family);
}

/** 登录链接（`PUBLIC_BASE_URL` 没配时返回 undefined，调用方只给令牌）。 */export function adminLoginUrl(config: AdminApiConfig, token: string): string | undefined {
  if (config.publicBaseUrl.length === 0) {
    return undefined;
  }
  return `${config.publicBaseUrl.replace(/\/+$/u, "")}/login?token=${encodeURIComponent(token)}`;
}

function parseBoolean(value: string | undefined): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "on", "yes"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "off", "no", ""].includes(normalized)) {
    return false;
  }
  return undefined;
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt((value ?? "").trim(), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
