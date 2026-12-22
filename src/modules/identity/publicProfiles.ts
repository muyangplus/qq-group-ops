import { WriteQueue } from "../../infra/db/writeQueue.js";
import type { PublicProfile, PublicProfileRepository } from "./publicProfileRepository.js";

const DAY_MS = 24 * 60 * 60 * 1_000;
const NICKNAME_MAX = 64;
/** 控制字符与双向控制符：留着会打乱后台的排版。 */
const UNSAFE_CHARS = /[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
/** 官方 openid 是 32 位十六进制；`bot:auto` 这类内部操作者没有头像。 */
const OPENID = /^[0-9a-f]{32}$/iu;

export interface PublicProfileOptions {
  repository?: PublicProfileRepository | undefined;
  queue?: WriteQueue | undefined;
  /** 机器人 AppID：没有它就拼不出头像地址。 */
  appId?: string | undefined;
  clock?: (() => number) | undefined;
}

/**
 * QQ 昵称与头像，**只给管理后台展示用**（群里的卡片仍按绑定号 / 短码称呼人）。
 *
 * 昵称只能从官方事件里顺带得到（查成员资料的接口要平台白名单），所以见一次记一次；
 * 内容没变时一天最多写一次库。
 */
export class PublicProfileService {
  private readonly profiles = new Map<string, PublicProfile>();
  private readonly repository: PublicProfileRepository | undefined;
  private readonly queue: WriteQueue;
  private readonly appId: string;
  private readonly clock: () => number;

  public constructor(options: PublicProfileOptions = {}) {
    this.repository = options.repository;
    this.queue = options.queue ?? new WriteQueue();
    this.appId = options.appId?.trim() ?? "";
    this.clock = options.clock ?? Date.now;
  }

  public async load(): Promise<void> {
    if (!this.repository) {
      return;
    }
    const rows = await this.repository.findAll();
    this.profiles.clear();
    for (const row of rows) {
      this.profiles.set(row.userId, row);
    }
  }

  /** 记下事件里带的昵称 / 头像；这次没带的那一项沿用旧值。 */
  public observe(
    userId: string,
    seen: { nickname?: string | undefined; avatarUrl?: string | undefined },
  ): void {
    const nickname = cleanNickname(seen.nickname);
    const avatarUrl = httpsUrl(seen.avatarUrl);
    if (nickname === "" && avatarUrl === "") {
      return;
    }
    const current = this.profiles.get(userId);
    const now = this.clock();
    const next: PublicProfile = {
      userId,
      nickname: nickname || (current?.nickname ?? ""),
      avatarUrl: avatarUrl || (current?.avatarUrl ?? ""),
      seenAt: new Date(now),
    };
    if (
      current !== undefined &&
      current.nickname === next.nickname &&
      current.avatarUrl === next.avatarUrl &&
      now - current.seenAt.getTime() < DAY_MS
    ) {
      return;
    }
    this.profiles.set(userId, next);
    const repository = this.repository;
    if (repository) {
      this.queue.enqueue("public-profile.save", () => repository.save(next));
    }
  }

  public nicknameOf(userId: string): string | undefined {
    return this.profiles.get(userId)?.nickname || undefined;
  }

  /** 官方给过地址就用它，否则按「AppID + openid」拼 QQ 头像服务的地址。 */
  public avatarUrlOf(userId: string): string | undefined {
    const official = this.profiles.get(userId)?.avatarUrl;
    if (official) {
      return official;
    }
    if (this.appId === "" || !OPENID.test(userId)) {
      return undefined;
    }
    return `https://q.qlogo.cn/qqapp/${encodeURIComponent(this.appId)}/${userId}/100`;
  }

  /** 删掉很久没出现过的人；返回删除条数。 */
  public async pruneOlderThan(cutoff: Date): Promise<number> {
    let removed = 0;
    for (const [userId, profile] of this.profiles) {
      if (profile.seenAt < cutoff) {
        this.profiles.delete(userId);
        removed += 1;
      }
    }
    const repository = this.repository;
    if (removed > 0 && repository) {
      this.queue.enqueue("public-profile.prune", () =>
        repository.removeSeenBefore(cutoff),
      );
      await this.queue.flush();
    }
    return removed;
  }
}

function cleanNickname(raw: string | undefined): string {
  const text = (raw ?? "").replace(UNSAFE_CHARS, "").trim();
  return [...text].slice(0, NICKNAME_MAX).join("");
}

function httpsUrl(raw: string | undefined): string {
  const text = raw?.trim() ?? "";
  return text.length <= 1_000 && /^https:\/\//iu.test(text) && URL.canParse(text)
    ? text
    : "";
}
