/**
 * 滑窗限流（E1-a）：管理 API 用它在**会话级**限制请求速率，超限返回 429。
 *
 * 令牌令牌桶那套更适合"排队等令牌"（活动通知），管理面要的是"直接拒绝"，所以这里用
 * 固定窗口计数：内存里记每个键最近的请求时间，窗口内超过上限就拒。
 * 重启即清零——对管理面足够（真正的防线是令牌一次性 + 短 TTL + 网络隔离）。
 */
export interface WindowRateLimiterOptions {
  /**
   * 每个窗口允许的请求数；`0` = 不限。
   *
   * 给函数 = **每次判定时取当前值**：会话限流是热改项（`adminApiRateLimitPerMinute`），
   * `/config` 改完必须立即生效（见 ADR-0066）。
   */
  limitPerWindow: number | (() => number);
  windowMs?: number | undefined;
  now?: (() => number) | undefined;
}

export class WindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private lastSweptAt = 0;
  private readonly limitSource: number | (() => number);
  private readonly windowMs: number;
  private readonly now: () => number;

  public constructor(options: WindowRateLimiterOptions) {
    this.limitSource = options.limitPerWindow;
    this.windowMs = options.windowMs ?? 60_000;
    this.now = options.now ?? (() => Date.now());
  }

  private get limit(): number {
    return typeof this.limitSource === "function"
      ? this.limitSource()
      : this.limitSource;
  }

  /** 消耗一个配额；返回 false 表示超限。 */
  public allow(key: string): boolean {
    if (this.limit <= 0) {
      return true;
    }
    const cutoff = this.now() - this.windowMs;
    this.sweep(cutoff);
    const recent = (this.hits.get(key) ?? []).filter((at) => at > cutoff);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(this.now());
    this.hits.set(key, recent);
    return true;
  }

  /** 每过一个窗口清一次没再来过的键：登录接口按来访 IP 记，不清会一直变多。 */
  private sweep(cutoff: number): void {
    if (this.lastSweptAt > cutoff) {
      return;
    }
    this.lastSweptAt = this.now();
    for (const [key, times] of this.hits) {
      if ((times.at(-1) ?? 0) <= cutoff) {
        this.hits.delete(key);
      }
    }
  }

  /** 某个键当前窗口内已用次数（测试与日志用）。 */
  public used(key: string): number {
    const cutoff = this.now() - this.windowMs;
    return (this.hits.get(key) ?? []).filter((at) => at > cutoff).length;
  }
}
