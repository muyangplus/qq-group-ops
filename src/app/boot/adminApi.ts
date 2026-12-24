import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";
import { startAdminApiHost, type AdminApiHost } from "../../adminApi/host.js";
import { describeListenFailure } from "../../adminApi/listenFailure.js";
import type { Runtime } from "../runtimeTypes.js";
import { appVersion } from "../../kernel/buildInfo.js";

const log = getLogger("main");

/**
 * 起管理 API 的同进程回环监听口（E1-d）。
 *
 * 三种「不起」都走同一条路：**不阻塞机器人启动**，只把原因写进日志：
 * - `ADMIN_API_ENABLED` 没开（`runtime.adminApiHost` 为 undefined）→ 静默返回；
 * - 纯内存模式没有令牌仓储 → 无法兑换登录令牌，起了也没人进得来；
 * - 端口被占 / 监听失败 → 管理面是旁路能力，不该拖垮收消息。
 */
export async function startAdminApiIfEnabled(
  runtime: Runtime,
): Promise<AdminApiHost | undefined> {
  const source = runtime.adminApiHost;
  if (!source) {
    return undefined;
  }
  const identity = source.buildIdentity;
  if (!source.tokens) {
    // 真机上这条曾经误导过一次：明明配了 SQLITE_PATH，却报「没有数据库」——
    // 真实原因是生产装配漏传了 adminTokens 仓储。所以这里必须把**实际原因**写清楚。
    log.warn("管理 API 已开启但拿不到令牌仓储，跳过监听口", {
      databaseDriver: source.databaseDriver,
      hint:
        source.databaseDriver === "memory"
          ? "当前是内存模式（DATABASE_URL=memory / SQLITE_PATH=:memory:）：没有令牌表，签发与兑换都无处落库；改回 SQLite 文件或 PostgreSQL 后重启。"
          : "数据库是持久化的，却拿到 undefined 的令牌仓储 —— 这是装配 bug（process 内没接上 adminTokens），请带着这行日志提 issue。",
    });
    return undefined;
  }
  try {
    return await startAdminApiHost({
      config: source.config,
      // 三项热配置（会话 TTL / 令牌 TTL / 限流）现取现用：改完立即生效（ADR-0066）
      hotConfig: source.hotConfig,
      tokens: source.tokens,
      backend: source.backend,
      version: appVersion(),
      // 构建自证（ADR-0065）：`/healthz` 与 `/status proc` 看得到「跑的是哪份产物、哪次构建」
      distFingerprint: identity?.distFingerprint,
      buildInfoCommit: identity?.buildInfoCommit,
      appliedVersion: identity?.appliedVersion,
      rollbackVersion: identity?.rollbackVersion,
      uptimeMs: () => Math.round(process.uptime() * 1000),
      logger: getLogger("admin-api"),
    });
  } catch (error) {
    log.error("管理 API 监听失败（机器人继续运行）", {
      error: formatError(error),
      hint: describeListenFailure({
        error,
        host: source.config.host,
        port: source.config.port,
        who: "in-process",
      }),
    });
    return undefined;
  }
}
