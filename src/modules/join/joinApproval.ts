import type { QQOfficialAPI } from "../../infra/qq/qqOfficial.js";
import { formatError } from "../../kernel/errors.js";
import { JoinDecisionMode, JoinRequestStatus } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import type { BlacklistService } from "../blacklist/blacklist.js";
import type {
  EffectiveGroupConfig,
  GroupConfigStore,
} from "../rules/groupConfig.js";
import {
  evaluateConfiguredJoinRules,
  type JoinAction,
  type JoinEvaluation,
  type JoinRuleEvaluator,
} from "./joinRules.js";
import {
  type JoinAuditService,
  JoinReviewConflictError,
  type JoinRequest,
} from "./joinAudit.js";
import { BLACKLIST_ACTOR, RULES_ACTOR } from "./joinReview.js";

const log = getLogger("join-approval");

/** 官方已经处理过这条申请时，本地移出待审批的审计理由。 */
export const ALREADY_HANDLED_REASON =
  "官方侧提示该申请已被处理（其它管理员 / 群管理后台），自动移出待审批";

/** 给操作者看的人话（审批/拒绝都会带这个前缀：审批失败：…）。 */
export const ALREADY_HANDLED_MESSAGE =
  "这条申请在 QQ 那边已经处理过了（可能是其它管理员或群管理后台），已从待审批里移除。";

/**
 * 官方是不是在说「这条申请已经被处理了」。
 *
 * 真机原文：`QQ official API error 400: 申请已经被处理` —— 说明这条申请在群管理后台
 * （或别的机器人）已经被通过 / 拒绝，官方那边已经没有它了；本地**不能**再把它留在待审批里
 * （否则每条都点一下报一次错、还占着「待审批 N 条」）。
 *
 * 判据用**消息文本**（官方没给稳定 error code）：只认「已经处理 / 已被处理 / 不存在」这类
 * 明确的终态措辞 —— 不能宽到把限流、超时、权限错误也当成「处理过了」。
 */
export function isAlreadyHandledError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error ?? "");
  if (text.length === 0) {
    return false;
  }
  return /已经被处理|已被处理|已经处理过|已被审批|申请不存在|不存在该申请|请求不存在/u.test(
    text,
  );
}

/** 按规则自动处理一条申请的结果。 */
export interface JoinRuleOutcome {
  action: "approve" | "reject" | "manual";
  opinion: string;
  /**
   * 是否推送给审核员：需要人工处理时总是推送；机器人已自动处理时，
   * 只有群配置 `notifyAutoApproved` 开启才推送结果。
   */
  notify: boolean;
}

type RuleDecision = Pick<
  JoinEvaluation,
  "action" | "matched" | "opinion" | "rejectReason"
>;

export interface JoinPreview {
  action: JoinAction;
  /** 算上旧开关和「入群审核」开关之后，真正在用的处理方式。 */
  mode: JoinDecisionMode;
  /** 识别到什么、缺什么；没有装配评估器时为空。 */
  evaluation: JoinEvaluation | undefined;
  /** 会发给申请人的拒绝理由；不拒绝时为空串。 */
  rejectReason: string;
}

/** 机器人已经做出、等待执行的自动决定。 */
interface AutoDecision {
  approve: boolean;
  /** 写入审计的审核人标记。 */
  actorId: string;
  /** 拒绝理由；为空时不传给官方。 */
  reason: string;
  opinion: string;
  notify: boolean;
  successLog: string;
  failureLog: string;
  logFields: Record<string, unknown>;
}

/**
 * 入群审批。
 *
 * 顺序很重要：先调用官方审批接口，成功后再更新本地状态与审计记录。
 * 否则会出现「机器人显示已通过、但群里其实没通过」的不一致。
 */
export class JoinApprovalService {
  public constructor(
    private readonly api: QQOfficialAPI,
    private readonly joinAudit: JoinAuditService,
    private readonly configStore: GroupConfigStore,
    private readonly joinRules?: JoinRuleEvaluator,
    /** 黑名单（§A5）：命中即**最高优先级**直接拒绝，先于一切入群规则。 */
    private readonly blacklist?: BlacklistService,
  ) {}

  /**
   * 按黑名单与群配置的入群规则自动决策；无法确定时保持人工审核。
   *
   * 已经处理过或正在处理的申请直接跳过：事件会重投，不能把人工拒绝的申请再自动通过一次。
   * `answerUnknown`：没能取到申请人的回答；这时不按规则拒绝，改为人工（黑名单照常拒绝）。
   * 黑名单先于群开关、决策模式和名单规则。官方接口失败时申请保持待审批，转人工。
   */
  public async applyJoinRules(
    groupId: string,
    requestId: string,
    options: { answerUnknown?: boolean } = {},
  ): Promise<JoinRuleOutcome> {
    const request = this.joinAudit.get(requestId);
    if (
      request.status !== JoinRequestStatus.Pending ||
      this.joinAudit.isReviewing(requestId)
    ) {
      log.debug("join request already handled, rules skipped", {
        groupId,
        requestId,
        status: request.status,
      });
      return settledOutcome(request.status);
    }
    const config = this.configStore.getAt(groupId, new Date());

    const blacklisted = this.blacklist?.hitFor(groupId, request.userId);
    if (blacklisted) {
      const reason =
        blacklisted.scope === "global"
          ? "申请人在全局黑名单中。"
          : "申请人在本群黑名单中。";
      return this.execute(groupId, request, {
        approve: false,
        actorId: BLACKLIST_ACTOR,
        reason,
        opinion: reason,
        notify: config.notifyAutoApproved,
        successLog: "join request auto rejected by blacklist",
        failureLog: "blacklist auto reject failed, keeping manual review",
        logFields: { scope: blacklisted.scope },
      });
    }

    const mode = effectiveMode(config);
    const evaluation = this.evaluateBy(mode, config, request.reason);
    if (!evaluation) {
      return manualReview("");
    }

    if (
      evaluation.action === "manual" ||
      (evaluation.action === "reject" && options.answerUnknown)
    ) {
      log.info("join request queued for manual review", {
        groupId,
        requestId,
        matched: evaluation.matched,
      });
      return manualReview(evaluation.opinion);
    }
    const approve = evaluation.action === "approve";
    return this.execute(groupId, request, {
      approve,
      actorId: RULES_ACTOR,
      reason: approve ? "" : buildRejectReason(evaluation.rejectReason),
      opinion: evaluation.opinion,
      notify: config.notifyAutoApproved,
      successLog: approve
        ? "auto approved join request"
        : "auto rejected join request",
      failureLog: "auto join decision failed, keeping manual review",
      logFields: { mode },
    });
  }

  /**
   * 试一试：这样回答会怎么处理。不查黑名单（和人有关，和回答无关），不留任何记录。
   *
   * 与 `applyJoinRules` 用同一套判断；全部人工时仍给出识别结果，供核对规则。
   */
  public preview(groupId: string, answer: string, at: Date): JoinPreview {
    const config = this.configStore.getAt(groupId, at);
    const mode = effectiveMode(config);
    const decided = this.evaluateBy(mode, config, answer);
    const action = decided?.action ?? "manual";
    const evaluation = this.joinRules
      ? evaluateConfiguredJoinRules(
          this.joinRules,
          { ...config, joinDecision: mode },
          answer,
          true,
        )
      : undefined;
    return {
      action,
      mode,
      evaluation,
      rejectReason:
        action === "reject" ? buildRejectReason(decided?.rejectReason ?? "") : "",
    };
  }

  /** 按规则判断一条回答；全部人工、或没有评估器可用时返回 `undefined`。 */
  private evaluateBy(
    mode: JoinDecisionMode,
    config: EffectiveGroupConfig,
    answer: string,
  ): RuleDecision | undefined {
    // 纯自动通过不需要规则评估器；按规则决策则需要
    if (
      mode === JoinDecisionMode.Manual ||
      (mode !== JoinDecisionMode.AutoApprove && !this.joinRules)
    ) {
      return undefined;
    }
    return this.joinRules
      ? evaluateConfiguredJoinRules(
          this.joinRules,
          { ...config, joinDecision: mode },
          answer,
          config.joinReviewOpinion,
        )
      : { action: "approve", matched: true, opinion: "", rejectReason: "" };
  }

  /** 审核员没写拒绝理由时，按入群规则说明缺什么；规则看不出问题时为空。 */
  public suggestRejectReason(requestId: string): string {
    if (!this.joinRules || !this.joinAudit.has(requestId)) {
      return "";
    }
    const { groupId, reason } = this.joinAudit.get(requestId);
    return evaluateConfiguredJoinRules(
      this.joinRules,
      this.configStore.get(groupId),
      reason,
      false,
    ).rejectReason;
  }

  public async approve(
    groupId: string,
    requestId: string,
    reviewerId: string,
    reason = "",
  ): Promise<JoinRequest> {
    const request = this.requireRequest(groupId, requestId);
    return this.joinAudit.whileReviewing(requestId, async () => {
      await this.reviewOfficially(groupId, request, true, reason);
      log.info("approved join request", { groupId, requestId, reviewerId });
      return this.joinAudit.approve(requestId, reviewerId);
    });
  }

  public async reject(
    groupId: string,
    requestId: string,
    reviewerId: string,
    reason = "",
  ): Promise<JoinRequest> {
    const request = this.requireRequest(groupId, requestId);
    // 人工理由是自由文本，压成单行并截断，避免长文 / 换行撑坏官方 `reject_reason`
    const normalizedReason = buildRejectReason(reason);
    return this.joinAudit.whileReviewing(requestId, async () => {
      await this.reviewOfficially(groupId, request, false, normalizedReason);
      log.info("rejected join request", {
        groupId,
        requestId,
        reviewerId,
        hasReason: normalizedReason.length > 0,
      });
      return this.joinAudit.reject(requestId, reviewerId, normalizedReason);
    });
  }

  /** 执行自动决定：先官方、后本地；官方失败时退回人工审核。 */
  private async execute(
    groupId: string,
    request: JoinRequest,
    decision: AutoDecision,
  ): Promise<JoinRuleOutcome> {
    const { requestId } = request;
    const { approve, actorId, reason, opinion, notify, logFields } = decision;
    try {
      await this.joinAudit.whileReviewing(requestId, async () => {
        await this.callOfficial(groupId, request, approve, reason);
        if (approve) {
          this.joinAudit.approve(requestId, actorId);
        } else {
          this.joinAudit.reject(requestId, actorId, reason);
        }
      });
      log.info(decision.successLog, { groupId, requestId, ...logFields });
      return { action: approve ? "approve" : "reject", opinion, notify };
    } catch (error) {
      // 已经被别处处理：不必再推给审核员，推了也是点一下报错
      if (isAlreadyHandledError(error)) {
        this.dropAlreadyHandled(requestId, groupId);
        return {
          action: "manual",
          opinion: ALREADY_HANDLED_MESSAGE,
          notify: false,
        };
      }
      log.error(decision.failureLog, {
        groupId,
        requestId,
        ...logFields,
        error: formatError(error),
      });
      return manualReview(opinion);
    }
  }

  /**
   * 人工审批的官方调用。
   *
   * 官方说「已经被处理」时，本地立即移出待审批，再抛一条给人看的说明：审批确实没成功，
   * 不能假装通过，但也不能让它一直挂在队列里。其它错误原样抛出，申请保持待审批，可重试。
   */
  private async reviewOfficially(
    groupId: string,
    request: JoinRequest,
    approve: boolean,
    reason: string,
  ): Promise<void> {
    try {
      await this.callOfficial(groupId, request, approve, reason);
    } catch (error) {
      if (!isAlreadyHandledError(error)) {
        throw error;
      }
      this.dropAlreadyHandled(request.requestId, groupId);
      throw new JoinReviewConflictError(ALREADY_HANDLED_MESSAGE);
    }
  }

  private async callOfficial(
    groupId: string,
    request: JoinRequest,
    approve: boolean,
    reason: string,
  ): Promise<void> {
    await this.api.approveJoinRequest(groupId, request.userId, approve, {
      joinRequestId: request.requestId,
      ...(reason ? { reason } : {}),
    });
  }

  /** 把「官方已处理」的本地申请移出待审批（幂等；已经不是待审批就什么都不做）。 */
  private dropAlreadyHandled(requestId: string, groupId: string): void {
    const removed = this.joinAudit.markHandledExternally(
      requestId,
      ALREADY_HANDLED_REASON,
    );
    log.warn("official already handled this join request, removed from pending", {
      groupId,
      requestId,
      removed,
    });
  }

  private requireRequest(groupId: string, requestId: string): JoinRequest {
    const request = this.joinAudit.get(requestId);
    if (request.groupId !== groupId) {
      throw new Error("join request does not belong to this group");
    }
    if (request.status !== JoinRequestStatus.Pending) {
      throw new JoinReviewConflictError("这条申请已经处理过了。");
    }
    return request;
  }
}

function manualReview(opinion: string): JoinRuleOutcome {
  return { action: "manual", opinion, notify: true };
}

/** 申请已有结论（或正在处理）：沿用现有结论，不推送、也不再调官方接口。 */
function settledOutcome(status: JoinRequestStatus): JoinRuleOutcome {
  const action =
    status === JoinRequestStatus.Approved
      ? "approve"
      : status === JoinRequestStatus.Rejected
        ? "reject"
        : "manual";
  return { action, opinion: "", notify: false };
}

/** 群关闭机器人或入群审核时一律人工；`autoApproveJoin` 是决策模式出现之前的旧开关。 */
function effectiveMode(config: EffectiveGroupConfig): JoinDecisionMode {
  if (!config.enabled || !config.joinAuditEnabled) {
    return JoinDecisionMode.Manual;
  }
  if (config.joinDecision !== JoinDecisionMode.Manual) {
    return config.joinDecision;
  }
  return config.autoApproveJoin
    ? JoinDecisionMode.AutoApprove
    : JoinDecisionMode.Manual;
}

/** 拒绝理由统一处理：压成单行（多行用「；」连接）并截断到 120 字；自动 / 人工两条路径共用。 */
function buildRejectReason(opinion: string): string {
  const compact = opinion
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join("；");
  if (compact.length <= 120) {
    return compact;
  }
  return `${compact.slice(0, 120)}…`;
}
