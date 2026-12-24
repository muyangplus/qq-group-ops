import { NativeWebSocketFactory } from "../../infra/qq/nativeWebSocketFactory.js";
import type { EventGateway } from "../../infra/qq/eventGateway.js";
import { QQOfficialEventMapper } from "../../infra/qq/qqOfficialEventMapper.js";
import { QQOfficialGateway } from "../../infra/qq/qqOfficialGateway.js";
import { WebhookEventGateway } from "../../infra/qq/webhookEventGateway.js";
import { isRateLimitedError } from "../../infra/qq/qqOfficial.js";
import type { Settings } from "../../kernel/config.js";
import { instrumentEventGateway } from "../../infra/qq/instrumentation.js";
import { runInBackground } from "../../kernel/backgroundTasks.js";
import { getLogger } from "../../kernel/logger.js";
import { retryWithBackoff } from "../../kernel/retry.js";
import { attachGateway } from "../gatewayRunner.js";
import type { Runtime } from "../runtimeTypes.js";
import { formatError } from "../../kernel/errors.js";
import { handleOfficialEvent } from "./officialEvents.js";

/** 启动阶段命中限流时的固定冷却时间。 */
const RATE_LIMIT_STARTUP_COOLDOWN_MS = 60_000;

const log = getLogger("main");

/** 进退群、好友、权限变化等事件：失败只记日志，停机时等它做完。 */
function handleInBackground(
  runtime: Runtime,
  info: { eventType: string; payload: unknown },
): void {
  runInBackground(`official-event:${info.eventType}`, () =>
    handleOfficialEvent(runtime, info),
  );
}

/** 按 `EVENT_MODE` 建事件通道（WebSocket 网关或 Webhook，二选一）。 */
export function createEventGateway(
  settings: Settings,
  runtime: Runtime,
): EventGateway {
  return instrumentEventGateway(
    settings.eventMode === "webhook"
      ? buildWebhookGateway(settings, runtime)
      : new QQOfficialGateway({
          api: runtime.api,
          createSocket: (url) => new NativeWebSocketFactory(url).create(),
          mapper: new QQOfficialEventMapper({
            onUnhandledEvent: (info) => handleInBackground(runtime, info),
          }),
          onHello: (heartbeatIntervalMs) => {
            log.debug("gateway hello", { heartbeatIntervalMs });
          },
          onReady: () => {
            log.info("gateway ready: bot authenticated");
          },
          onError: (error) => {
            log.error("gateway error", { error: formatError(error) });
          },
          onReconnect: (info) => {
            log.warn("gateway reconnect scheduled", {
              attempt: info.attempt,
              delayMs: info.delayMs,
              reason: info.reason,
              rateLimited: info.rateLimited,
            });
          },
          onGroupMessageMode: (groupId, enabled) => {
            runtime.groupMessageMode.setEnabled(groupId, enabled);
            void runtime.flush();
            log.info("group full-message mode changed", { groupId, enabled });
          },
        }),
    log,
  );
}

/** 接上网关：失败重试，命中限流改用较长的固定冷却。 */
export async function startGateway(
  runtime: Runtime,
  gateway: EventGateway,
): Promise<void> {
  try {
    await retryWithBackoff(() => attachGateway(runtime, gateway), {
      maxAttempts: 3,
      initialDelayMs: 2_000,
      maxDelayMs: 15_000,
      label: "gateway-start",
      // 命中限流时不要按指数退避硬打，改用较长的固定冷却。
      delayFor: (error) =>
        isRateLimitedError(error) ? RATE_LIMIT_STARTUP_COOLDOWN_MS : undefined,
      onRetry: (info) => {
        log.warn("gateway start failed, retrying", {
          attempt: info.attempt,
          delayMs: info.delayMs,
          rateLimited: isRateLimitedError(info.error),
          error: formatError(info.error),
        });
      },
    });
  } catch (error) {
    if (isRateLimitedError(error)) {
      throw new Error(
        "QQ 开放平台接口触发频率限制，已多次重试仍失败。\n" +
          "请等待 1-2 分钟后重新启动；access token 与网关地址已缓存，" +
          "下次启动不会再请求 /gateway。",
        { cause: error },
      );
    }
    throw error;
  }
}

/**
 * §D5：装配 Webhook 事件通道（`EVENT_MODE=webhook`）。
 *
 * 与 WebSocket 网关**二选一**：两条通道同时开会把同一条事件消费两次。
 * 密钥用于 Ed25519 验签（官方回调签名 + `op=13` URL 校验握手），
 * 缺省取机器人密钥 `QQ_BOT_CLIENT_SECRET`，可用 `WEBHOOK_SECRET` 单独覆盖。
 */
function buildWebhookGateway(
  settings: Settings,
  runtime: Runtime,
): WebhookEventGateway {
  if (settings.webhookSecret.length === 0) {
    throw new Error(
      "EVENT_MODE=webhook 需要 WEBHOOK_SECRET（或 QQ_BOT_CLIENT_SECRET）来校验回调签名",
    );
  }
  return new WebhookEventGateway({
    secret: settings.webhookSecret,
    port: settings.webhookPort,
    host: settings.webhookHost,
    path: settings.webhookPath,
    mapper: new QQOfficialEventMapper({
      onUnhandledEvent: (info) => handleInBackground(runtime, info),
    }),
  });
}
