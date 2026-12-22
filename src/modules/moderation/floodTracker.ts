import { createHash } from "node:crypto";

import type { IncomingMessage } from "../../kernel/models.js";

/**
 * 刷屏判断：同一个人在同一个群里短时间连发，或重复发同一句话。
 *
 * 只在内存里记最近几条的时间、消息 id 和正文哈希，不留原文，重启后从头数。
 */

export interface FloodRules {
  readonly maxMessages: number;
  readonly windowSeconds: number;
  /** 0 = 不看重复。 */
  readonly maxRepeats: number;
}

export type FloodResult =
  | { readonly kind: "none" }
  /** 刚处理过的同一波：补撤回，不再重复处罚。 */
  | { readonly kind: "tail" }
  | {
      readonly kind: "flood";
      readonly reason: string;
      /** 同一波里更早的消息，一起撤回。 */
      readonly earlierIds: readonly string[];
    };

/** 重复发言按这么长时间内算。 */
export const REPEAT_WINDOW_SECONDS = 60;
/** 处理之后这段时间内的消息算同一波。 */
const TAIL_MS = 10_000;
/** 每这么多条消息清一次早就没动静的人。 */
const SWEEP_EVERY = 1_000;

interface Entry {
  readonly at: number;
  readonly messageId: string;
  /** 正文哈希；只有图片时为空，不参与重复判断。 */
  readonly hash: string;
}

interface Sender {
  entries: Entry[];
  tailUntil: number;
}

const NONE: FloodResult = { kind: "none" };

export class FloodTracker {
  private readonly senders = new Map<string, Sender>();
  private seen = 0;

  public observe(
    { groupId, userId, messageId, content, sentAt, receivedAt }: IncomingMessage,
    { maxMessages, windowSeconds, maxRepeats }: FloodRules,
  ): FloodResult {
    // 断线重连会一次补发很多条，按收到的时间算会误判，所以优先用发送时间
    const at = (sentAt ?? receivedAt).getTime();
    const keepMs = Math.max(windowSeconds, REPEAT_WINDOW_SECONDS) * 1000;
    this.sweep(at);
    const key = `${groupId}\u0000${userId}`;
    const sender = this.senders.get(key) ?? { entries: [], tailUntil: 0 };
    this.senders.set(key, sender);
    if (sender.entries.some((entry) => entry.messageId === messageId)) {
      return NONE;
    }
    if (at < sender.tailUntil) {
      return { kind: "tail" };
    }
    const hash = hashOf(content);
    const entries = [
      ...sender.entries.filter((entry) => entry.at > at - keepMs),
      { at, messageId, hash },
    ];
    sender.entries = entries;

    const recent = entries.filter((entry) => entry.at > at - windowSeconds * 1000);
    if (recent.length >= maxMessages) {
      return this.trip(
        sender,
        at,
        recent,
        `${windowSeconds} 秒内发了 ${recent.length} 条消息`,
      );
    }
    const repeats =
      maxRepeats > 0 && hash !== ""
        ? entries.filter(
            (entry) =>
              entry.hash === hash && entry.at > at - REPEAT_WINDOW_SECONDS * 1000,
          )
        : [];
    return maxRepeats > 0 && repeats.length >= maxRepeats
      ? this.trip(sender, at, repeats, `重复发送同样的内容 ${repeats.length} 次`)
      : NONE;
  }

  private trip(
    sender: Sender,
    at: number,
    burst: readonly Entry[],
    reason: string,
  ): FloodResult {
    sender.entries = [];
    sender.tailUntil = at + TAIL_MS;
    return {
      kind: "flood",
      reason,
      earlierIds: burst.slice(0, -1).map((entry) => entry.messageId),
    };
  }

  private sweep(now: number): void {
    this.seen += 1;
    if (this.seen % SWEEP_EVERY !== 0) {
      return;
    }
    const cutoff = now - 10 * 60_000;
    for (const [key, { entries, tailUntil }] of this.senders) {
      if ((entries.at(-1)?.at ?? tailUntil) < cutoff) {
        this.senders.delete(key);
      }
    }
  }
}

/** 大小写和空白不同也算同一句话。 */
function hashOf(content: string): string {
  const text = content.toLowerCase().replace(/\s+/gu, "");
  return text === "" ? "" : createHash("sha256").update(text).digest("base64");
}
