import { randomUUID } from "node:crypto";

import type { WriteQueue } from "../../infra/db/writeQueue.js";
import {
  classifyKeyboardFailure,
  SILENCED_DETAIL,
  type RichMessageSender,
  type RichSendResult,
} from "../../bot/richMessages.js";
import { AuditStatus } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import type { AuditLog } from "../audit/audit.js";
import {
  reserveGlobalCode,
  seedGlobalCode,
  SHORT_CODE_LENGTH,
} from "../identity/shortCodes.js";
import {
  tallyPoll,
  type Poll,
  type PollDraft,
  type PollTally,
  type PollVote,
} from "./poll.js";
import { pollCard, pollResultCard } from "./pollCards.js";
import type { PollRepository } from "./pollRepository.js";

const log = getLogger("polls");

/** 每个群同时进行的投票数上限（列表卡每个投票占一行按钮）。 */
export const MAX_OPEN_POLLS_PER_GROUP = 4;
/** 群里「看票数」的最小间隔，免得一人点一次就刷一张卡。 */
const RESULT_COOLDOWN_MS = 30_000;

export type VoteOutcome = "voted" | "changed" | "same" | "closed";

export type StartPollResult =
  | { ok: true; poll: Poll; /** 没等到 QQ 的回应，卡片可能没发出去。 */ unconfirmed: boolean }
  | { ok: false; error: string };

export interface PollServiceOptions {
  repository?: PollRepository | undefined;
  queue?: WriteQueue | undefined;
  sender: Pick<RichMessageSender, "sendToGroup">;
  audit?: AuditLog | undefined;
  now?: () => Date;
}

/** 群投票：内存为准、写穿透落库；每人每个投票只有一票，可以改选。 */
export class PollService {
  private readonly polls = new Map<string, Poll>();
  /** 投票短码 → 用户 → 选票。 */
  private readonly votes = new Map<string, Map<string, PollVote>>();
  private readonly resultShownAt = new Map<string, number>();
  private readonly now: () => Date;

  public constructor(private readonly options: PollServiceOptions) {
    this.now = options.now ?? (() => new Date());
  }

  public async load(): Promise<void> {
    const { repository } = this.options;
    if (!repository) {
      return;
    }
    const polls = await repository.findPolls();
    const votes = await repository.findVotes();
    this.polls.clear();
    this.votes.clear();
    for (const poll of polls) {
      seedGlobalCode(poll.code);
      this.polls.set(poll.code, poll);
      this.votes.set(poll.code, new Map());
    }
    for (const vote of votes) {
      this.votes.get(vote.pollCode)?.set(vote.userId, vote);
    }
  }

  /** 按短码找（`#` 可有可无，不分大小写）。 */
  public find(code: string | undefined): Poll | undefined {
    return this.polls.get((code ?? "").trim().replace(/^#/u, "").toUpperCase());
  }

  /** 本群的投票：进行中的在前，各自按新到旧。 */
  public list(groupId: string): Poll[] {
    return [...this.polls.values()]
      .filter((poll) => poll.groupId === groupId)
      .sort(
        (left, right) =>
          Number(this.isOpen(right)) - Number(this.isOpen(left)) ||
          right.createdAt.getTime() - left.createdAt.getTime(),
      );
  }

  public isOpen(poll: Poll): boolean {
    return poll.endedAt === undefined && this.now() < poll.endsAt;
  }

  public tally(poll: Poll): PollTally {
    return tallyPoll(poll, this.votes.get(poll.code)?.values() ?? []);
  }

  /**
   * 发起投票并把投票卡发到群里。
   *
   * 投票只能靠按钮，所以带按钮的卡发不出去就不发起，也不降级成没有按钮的卡。
   */
  public async start(
    groupId: string,
    draft: PollDraft,
    actorId: string,
  ): Promise<StartPollResult> {
    const open = this.list(groupId).filter((poll) => this.isOpen(poll));
    if (open.length >= MAX_OPEN_POLLS_PER_GROUP) {
      return {
        ok: false,
        error: `本群已有 ${open.length} 个投票在进行，请先结束一个再发起。`,
      };
    }
    const createdAt = this.now();
    const poll: Poll = {
      code: reserveGlobalCode(SHORT_CODE_LENGTH),
      groupId,
      title: draft.title,
      options: draft.options,
      createdBy: actorId,
      createdAt,
      endsAt: new Date(createdAt.getTime() + draft.durationMs),
    };
    // 先登记再发卡：卡片一出现就可能有人点
    this.polls.set(poll.code, poll);
    this.votes.set(poll.code, new Map());
    this.enqueue("poll.save", (repository) => repository.savePoll(poll));

    const sent = await this.options.sender.sendToGroup(groupId, pollCard(poll), {
      requireKeyboard: true,
    });
    const unconfirmed = sent.outcomeUnknown === true;
    if (!unconfirmed && (!sent.ok || sent.mode === "none")) {
      this.remove(poll.code);
      log.warn("poll card not delivered", { groupId, error: sent.detail });
      return { ok: false, error: explainSendFailure(sent) };
    }
    this.audit(poll, actorId, "poll_create", `发起投票「${poll.title}」`);
    return { ok: true, poll, unconfirmed };
  }

  public vote(poll: Poll, userId: string, option: number): VoteOutcome {
    const votes = this.votes.get(poll.code);
    if (!votes || !this.isOpen(poll) || poll.options[option] === undefined) {
      return "closed";
    }
    const previous = votes.get(userId);
    if (previous?.option === option) {
      return "same";
    }
    const vote: PollVote = {
      pollCode: poll.code,
      userId,
      option,
      votedAt: this.now(),
    };
    votes.set(userId, vote);
    this.enqueue("poll.vote", (repository) => repository.saveVote(vote));
    return previous ? "changed" : "voted";
  }

  /** 群里能不能现在发一张票数卡；能发就顺便开始计间隔。 */
  public claimResultCard(poll: Poll): boolean {
    const now = this.now().getTime();
    const last = this.resultShownAt.get(poll.code);
    if (last !== undefined && now - last < RESULT_COOLDOWN_MS) {
      return false;
    }
    this.resultShownAt.set(poll.code, now);
    return true;
  }

  /** 结束投票；已经结束过返回 `undefined`，保证结果只公布一次。 */
  public end(poll: Poll, actorId: string): Poll | undefined {
    const current = this.polls.get(poll.code);
    if (!current || current.endedAt !== undefined) {
      return undefined;
    }
    const ended: Poll = { ...current, endedAt: this.now() };
    this.polls.set(ended.code, ended);
    this.enqueue("poll.save", (repository) => repository.savePoll(ended));
    this.audit(
      ended,
      actorId,
      "poll_end",
      `结束投票「${ended.title}」，共 ${this.tally(ended).total} 票`,
    );
    return ended;
  }

  /** 把结果发到投票所在的群。 */
  public announceResult(poll: Poll): Promise<RichSendResult> {
    return this.options.sender.sendToGroup(
      poll.groupId,
      pollResultCard(poll, this.tally(poll), false),
    );
  }

  /** 结束到期的投票并公布结果；先落库再发，重启不会重复公布。 */
  public async runOnce(): Promise<void> {
    const due = [...this.polls.values()].filter(
      (poll) => poll.endedAt === undefined && this.now() >= poll.endsAt,
    );
    for (const poll of due) {
      const ended = this.end(poll, "system");
      if (!ended) {
        continue;
      }
      await this.options.queue?.flush();
      const sent = await this.announceResult(ended);
      if (!sent.ok) {
        log.warn("poll result not delivered", {
          groupId: ended.groupId,
          code: ended.code,
          error: sent.detail,
        });
      }
    }
  }

  /** 删掉早就结束的投票和选票；返回删除的投票数。 */
  public async pruneOlderThan(cutoff: Date): Promise<number> {
    const expired = [...this.polls.values()].filter(
      ({ endedAt }) => endedAt !== undefined && endedAt < cutoff,
    );
    for (const { code } of expired) {
      this.remove(code);
    }
    if (expired.length > 0) {
      await this.options.queue?.flush();
    }
    return expired.length;
  }

  private remove(code: string): void {
    this.polls.delete(code);
    this.votes.delete(code);
    this.resultShownAt.delete(code);
    this.enqueue("poll.remove", (repository) => repository.removePoll(code));
  }

  private enqueue(
    label: string,
    task: (repository: PollRepository) => Promise<void>,
  ): void {
    const { repository, queue } = this.options;
    if (repository) {
      queue?.enqueue(label, () => task(repository));
    }
  }

  private audit(
    poll: Poll,
    actorId: string,
    action: string,
    reason: string,
  ): void {
    this.options.audit?.append({
      recordId: randomUUID(),
      groupId: poll.groupId,
      actorId,
      action,
      status: AuditStatus.Executed,
      reason,
      createdAt: this.now(),
    });
  }
}

/** 投票卡没发出去的原因，用管理员看得懂的话说。 */
function explainSendFailure({ detail }: RichSendResult): string {
  if (detail === SILENCED_DETAIL) {
    return "机器人正在静默中，投票没有发起。";
  }
  switch (classifyKeyboardFailure(detail)) {
    case "content":
      return "投票没有发起：QQ 判定内容违规，请换个说法再试。";
    case "sandbox":
      return "投票没有发起：机器人还在沙箱环境，不能往这个群发消息。";
    default:
      return [
        "投票没有发起：QQ 没有接受带按钮的消息，而投票只能靠点按钮。",
        "最常见的原因是机器人没有「自定义按钮」权限，请到 QQ 开放平台为机器人申请开通，再重新发起。",
        `QQ 返回：${detail}`,
      ].join("\n");
  }
}
