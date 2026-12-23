import { randomUUID } from "node:crypto";

import { closeLogging, configureLogging, getLogger } from "../kernel/logger.js";
import { AuditStatus } from "../kernel/enums.js";
import { loadSettings } from "../kernel/config.js";
import { loadEnvFile } from "../kernel/env.js";
import { connectPersistence } from "../app/persistence.js";
import { IdentityMapService } from "../modules/identity/identityMap.js";
import { PublicProfileService } from "../modules/identity/publicProfiles.js";
import { PlatformSettingsStore } from "../modules/settings/platformSettings.js";
import { ShortCodeService } from "../modules/identity/shortCodes.js";
import { adminLoginUrl, loadAdminApiConfig, readAdminApiHotConfig } from "./config.js";
import { createAdminApiEntities } from "./entityRef.js";
import { createInspection } from "./inspection.js";
import { describeListenFailure } from "./listenFailure.js";
import { buildAdminApiServer } from "./server.js";

/**
 * 管理 API 的**只读巡检入口**（E1，认证方案 B2；E1-d 起降级为只读）。
 *
 * 写操作（审批 / 改规则 / 活动状态 / 名单导出）只在**机器人进程内**的那个回环监听口上
 * （`src/adminApi/host.ts`，见 docs/ADMIN-API.md §2）：那里才有机器人的内存态服务图。
 * 这个独立进程只读仓储，用于「不想重启机器人、只想看状态 / 审计」的场景——
 * 它注册的写端点一律回 503。
 *
 * 启动：`pnpm admin:api`（需要先 `pnpm build`，或开发时用 `tsx src/adminApi/main.ts`）。
 * 未开启（`ADMIN_API_ENABLED` 非 true）时**什么都不做**，不监听端口。
 */
async function main(): Promise<void> {
  // 和 `src/main.ts` 一样先读 `.env`：否则「在应用目录里跑 pnpm admin:api」会看不到
  // 任何配置（进程环境变量本来就有优先级，真实存在的变量不会被覆盖）。
  loadEnvFile();
  const settings = loadSettings();
  configureLogging({
    level: settings.logLevel,
    file: settings.logFile,
    console: settings.logConsole,
    color: settings.logColor,
  });
  const log = getLogger("admin-api");
  const config = loadAdminApiConfig();
  if (!config.enabled) {
    log.info("admin api disabled", { hint: "ADMIN_API_ENABLED 未开启，未监听任何端口。" });
    await closeLogging();
    return;
  }

  const persistence = await connectPersistence(settings);
  if (!persistence) {
    throw new Error(
      "管理 API 需要数据库：DATABASE_URL=memory 时无法签发/兑换登录令牌。",
    );
  }

  // 展示层：只读巡检进程也能把「群号 / QQ号 / 短码」解出来 —— 靠的是同一批表
  // （`identity_bindings` + `short_codes`），不另造口径。
  const identityMap = new IdentityMapService(persistence.identityBindings);
  const shortCodes = new ShortCodeService(persistence.shortCodes);
  const publicProfiles = new PublicProfileService({
    repository: persistence.publicProfiles,
    appId: settings.qqBotAppId,
  });
  await Promise.all([identityMap.reload(), shortCodes.load(), publicProfiles.load()]);
  const entities = createAdminApiEntities({
    qqOf: (userId) => identityMap.getQq(userId),
    groupNumberOf: (groupId) => identityMap.getGroupNumber(groupId),
    // 只查不造：巡检进程不该顺手给历史数据发短码
    shortCodeOf: (kind, targetId) => shortCodes.existingCode(kind, targetId),
    nicknameOf: (userId) => publicProfiles.nicknameOf(userId),
    avatarUrlOf: (userId) => publicProfiles.avatarUrlOf(userId),
  });

  // 平台热配置（定时发言总开关 / 每小时上限等）：只读巡检进程也读同一份
  // （`.env` 默认 + 库里的覆盖），这样页面上看到的「会不会触发」与机器人进程一致。
  const platform = new PlatformSettingsStore(
    settings,
    persistence.platformSettings,
  );
  await platform.load();

  const inspection = createInspection(persistence, { entities, platform });

  const server = buildAdminApiServer({
    config,
    // 热配置（会话 TTL / 令牌 TTL / 限流 / 群管理员能否登录）与机器人进程同一份库：现取现用（ADR-0066）
    hotConfig: () => readAdminApiHotConfig(platform),
    tokens: persistence.adminTokens,
    version: process.env.npm_package_version ?? "unknown",
    uptimeMs: () => Math.round(process.uptime() * 1000),
    // 只读巡检模式也能把管理前台托管起来（同一个 ADMIN_API_WEB_DIR 开关）
    webRoot: config.webDir,
    // 只读状态（E1-c）：数据库类型 + 启动期迁移问题数（问题详情在机器人侧 /status proc）
    statusProvider: async () => ({
      database: persistence.driver,
      migrationIssues: persistence.migration.issues.length,
      activeTokens: await persistence.adminTokens.countActive(),
    }),
    auditReader: inspection.auditReader,
    readers: inspection.readers,
    // 权限画像（E2-d）与只读门槛（E1-g）共用同一份视图
    permissionsOf: inspection.permissionsOf,
    // 顶栏展示名：只读巡检进程也把 QQ号 / 短码解出来（同一批表）
    userRefOf: (userId) => entities.user(userId),
    // 只读巡检模式也按同一套门槛：能登进来不等于能看全量数据
    readAccessOf: inspection.permissionsOf,
    // 只读巡检进程没有内存态审计存储，直接写审计表
    auditDenied: (input) => {
      persistence.audit.append({
        recordId: randomUUID(),
        groupId: input.groupId,
        actorId: input.actorId,
        action: "admin_api:denied",
        status: AuditStatus.Rejected,
        reason: `${input.route} ${input.reason}`,
        createdAt: new Date(),
      });
    },
  });

  let closing = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (closing) {
      return;
    }
    closing = true;
    log.info("admin api shutting down", { signal });
    await server.app.close().catch(() => undefined);
    await persistence.close().catch(() => undefined);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  // 监听失败要说清「谁占了端口、写操作还能不能用」，别只丢一句 EADDRINUSE 就退出
  try {
    await server.app.listen({ host: config.host, port: config.port });
  } catch (error) {
    log.error("管理 API 监听失败，已退出", {
      error: error instanceof Error ? error.message : String(error),
      hint: describeListenFailure({
        error,
        host: config.host,
        port: config.port,
        who: "inspect",
      }),
    });
    await shutdown("listen-failed");
    process.exitCode = 1;
    return;
  }
  log.info("admin api listening", {
    host: config.host,
    port: config.port,
    secureCookie: config.cookieSecure,
    loginUrl: config.publicBaseUrl.length > 0,
    mode: "readonly",
  });
  log.warn(
    "只读巡检模式：写端点（审批 / 规则 / 活动 / 导出）未装配，调用会回 503；" +
      "写操作请用机器人进程内的那个监听口。",
  );
  if (config.publicBaseUrl.length === 0) {
    log.warn(
      "ADMIN_API_PUBLIC_BASE_URL 未配置：/admin login 只会给出令牌，登录页需要手工粘贴。",
    );
  } else {
    // 只打一条示例，说明链接形状（真令牌在私信里，不落日志）
    log.info("admin api login link shape", {
      example: adminLoginUrl(config, "<token>"),
    });
  }
}

main().catch(async (error: unknown) => {
  getLogger("admin-api").error("admin api failed to start", {
    error: error instanceof Error ? error.message : String(error),
  });
  await closeLogging().catch(() => undefined);
  process.exitCode = 1;
});
