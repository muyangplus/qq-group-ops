import { defaultSleep, retryWithBackoff, type SleepFn } from "../../kernel/retry.js";
import { KeyedQueue } from "../../kernel/keyedQueue.js";
import { isRateLimitedError, isUnknownOutcomeError } from "./qqOfficialError.js";

export interface SendThrottleOptions {
  /** 两次发送之间的最小间隔，避免短时间连发触发 22009。 */
  minIntervalMs?: number;
  maxAttempts?: number;
  initialRetryDelayMs?: number;
  maxRetryDelayMs?: number;
  /** 命中限流后的固定冷却时间。 */
  rateLimitDelayMs?: number;
  jitterRatio?: number;
  random?: () => number;
  sleep?: SleepFn;
  isRateLimited?: (error: unknown) => boolean;
  onRetry?: (info: { attempt: number; delayMs: number; error: unknown }) => void;
  now?: () => number;
}

export const DEFAULT_SEND_MIN_INTERVAL_MS = 400;
export const DEFAULT_SEND_RATE_LIMIT_DELAY_MS = 5_000;
/** 同时等 QQ 回应的发送数上限。 */
const MAX_IN_FLIGHT = 5;

/**
 * 出站消息节流器。
 *
 * 官方对被动的群聊/单聊回复有频控（单聊同一 msg_id 最多回复 5 次，群聊有效期 5 分钟，
 * 超频返回 22009）。这里给所有出站消息强制最小间隔，命中限流后再退避重试，
 * 避免业务侧无意中的连发把配额打满。
 *
 * 同一队（`lane`）里的逐条发，前一条有结果才发下一条；不同队的只错开开始时间，不互相等。
 */
export class SendThrottle {
  private readonly lanes = new KeyedQueue(MAX_IN_FLIGHT);
  /** 下一条最早什么时候能开始。 */
  private nextStartAt = Number.NEGATIVE_INFINITY;
  private readonly minIntervalMs: number;
  private readonly maxAttempts: number;
  private readonly initialRetryDelayMs: number;
  private readonly maxRetryDelayMs: number;
  private readonly rateLimitDelayMs: number;
  private readonly jitterRatio: number;
  private readonly random: () => number;
  private readonly sleep: SleepFn;
  private readonly isRateLimited: (error: unknown) => boolean;
  private readonly onRetry: SendThrottleOptions["onRetry"];
  private readonly now: () => number;

  public constructor(options: SendThrottleOptions = {}) {
    this.minIntervalMs = options.minIntervalMs ?? DEFAULT_SEND_MIN_INTERVAL_MS;
    this.maxAttempts = options.maxAttempts ?? 3;
    this.initialRetryDelayMs = options.initialRetryDelayMs ?? 1_000;
    this.maxRetryDelayMs = options.maxRetryDelayMs ?? 10_000;
    this.rateLimitDelayMs =
      options.rateLimitDelayMs ?? DEFAULT_SEND_RATE_LIMIT_DELAY_MS;
    this.jitterRatio = options.jitterRatio ?? 0.2;
    this.random = options.random ?? Math.random;
    this.sleep = options.sleep ?? defaultSleep;
    this.isRateLimited = options.isRateLimited ?? isRateLimitedError;
    this.onRetry = options.onRetry;
    this.now = options.now ?? Date.now;
  }

  /** 排队执行一次发送；不给 `lane` 时按 `label` 分队。 */
  public run<T>(label: string, task: () => Promise<T>, lane = label): Promise<T> {
    return this.lanes.run(lane, () => this.execute(label, task));
  }

  private async execute<T>(label: string, task: () => Promise<T>): Promise<T> {
    const now = this.now();
    const startAt = Math.max(now, this.nextStartAt);
    // 先占住时间再等：同时来的几条各排各的，不会挤在一起
    this.nextStartAt = startAt + this.minIntervalMs;
    if (startAt > now) {
      await this.sleep(startAt - now);
    }
    return retryWithBackoff(task, {
      maxAttempts: this.maxAttempts,
      initialDelayMs: this.initialRetryDelayMs,
      maxDelayMs: this.maxRetryDelayMs,
      jitterRatio: this.jitterRatio,
      random: this.random,
      sleep: this.sleep,
      label: `send:${label}`,
      // **结果未知的失败不重试**：消息是非幂等的，超时后平台可能已经发出去了，
      // 再退避重试就是第二条（见 `isUnknownOutcomeError` 与 ADR-0063）。
      shouldRetry: (error) => !isUnknownOutcomeError(error),
      delayFor: (error) =>
        this.isRateLimited(error) ? this.rateLimitDelayMs : undefined,
      ...(this.onRetry ? { onRetry: this.onRetry } : {}),
    });
  }
}
