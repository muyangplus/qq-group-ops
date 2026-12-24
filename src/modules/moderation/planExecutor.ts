import type { QQOfficialAPI } from "../../infra/qq/qqOfficial.js";
import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";
import type { IncomingMessage } from "../../kernel/models.js";
import type { BlacklistService } from "../blacklist/blacklist.js";
import type { ModerationPlan } from "./messageVerdict.js";

/** 处置：按计划依次执行 撤回 → 禁言 → 撤回同一波更早的消息 → 踢出 → 拉黑 → 警告。 */

const log = getLogger("message-guard");

const FAILED_SUFFIX = "_failed";

export interface ExecutionResult {
  /** 至少有一个动作成功。 */
  readonly executed: boolean;
  /** `recall+mute_failed+warn` 这样的执行明细；没有动作时是 `allow`。 */
  readonly detail: string;
}

export class PlanExecutor {
  public constructor(
    private readonly api: QQOfficialAPI,
    private readonly blacklist: BlacklistService | undefined,
  ) {}

  public async execute(
    plan: ModerationPlan,
    { groupId, userId, messageId }: IncomingMessage,
    sendWarning: () => Promise<void>,
  ): Promise<ExecutionResult> {
    const earlier = plan.earlierMessageIds ?? [];
    const steps: Array<[boolean, string, () => Promise<unknown>]> = [
      [
        plan.recall,
        "recall",
        () => this.api.recallGroupMessage(groupId, messageId),
      ],
      [
        plan.mute,
        "mute",
        () =>
          this.api.muteGroupMember(groupId, userId, plan.muteDurationSeconds),
      ],
      [
        plan.recall && earlier.length > 0,
        "recall_earlier",
        () => this.recallAll(groupId, earlier),
      ],
      [plan.kick, "remove", () => this.api.removeGroupMember(groupId, userId)],
      [plan.blacklist, "blacklist", () => this.addToBlacklist(groupId, userId)],
      [plan.warn, "warn", sendWarning],
    ];
    const details: string[] = [];
    for (const [enabled, label, run] of steps) {
      if (enabled) {
        details.push(await attempt(label, run));
      }
    }
    return {
      executed: details.some((detail) => !detail.endsWith(FAILED_SUFFIX)),
      detail: details.length > 0 ? details.join("+") : "allow",
    };
  }

  /** 同一波刷屏里更早的消息：逐条撤回，有一条失败不影响其余，都失败才算失败。 */
  private async recallAll(
    groupId: string,
    messageIds: readonly string[],
  ): Promise<void> {
    let failure: unknown;
    let recalled = 0;
    for (const messageId of messageIds) {
      try {
        await this.api.recallGroupMessage(groupId, messageId);
        recalled += 1;
      } catch (error) {
        failure = error;
      }
    }
    log.info("flood messages recalled", {
      groupId,
      recalled,
      total: messageIds.length,
    });
    if (recalled === 0) {
      throw failure;
    }
  }

  /**
   * §A5/§B2：拉黑**不自动踢人** —— 本地黑名单立即生效（入群审批最高优先级拒绝），
   * 再尝试官方群拉黑（官方要求目标不在群中，人在群里时会失败，只记日志）。
   */
  private async addToBlacklist(groupId: string, userId: string): Promise<void> {
    if (!this.blacklist) {
      throw new Error("blacklist service unavailable");
    }
    await this.blacklist.add({
      scope: "group",
      groupId,
      userId,
      actorId: "bot:auto",
      source: "keyword",
      reason: "命中群规则",
      kick: false,
    });
  }
}

/** 单个动作失败不影响其他动作与审计记录，失败信息带 `_failed` 后缀。 */
async function attempt(
  label: string,
  run: () => Promise<unknown>,
): Promise<string> {
  try {
    await run();
    return label;
  } catch (error) {
    log.warn("moderation action failed", {
      action: label,
      error: formatError(error),
    });
    return `${label}${FAILED_SUFFIX}`;
  }
}
