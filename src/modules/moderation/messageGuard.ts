import { randomUUID } from "node:crypto";

import { encodeCallback } from "../../bot/callbackData.js";
import { type CardButton, renderCard, singleLine } from "../../bot/cardTemplate.js";
import type { RichMessage, RichMessageSender } from "../../bot/richMessages.js";
import type { QQOfficialAPI } from "../../infra/qq/qqOfficial.js";
import { AuditStatus, ModerationAction } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import type { IncomingMessage, RuleMatch } from "../../kernel/models.js";
import { utcNow } from "../../kernel/models.js";
import type { AuditLog } from "../audit/audit.js";
import { AuditLogStore } from "../audit/audit.js";
import type { BlacklistService } from "../blacklist/blacklist.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { GroupConfigStore } from "../rules/groupConfig.js";
import { formatDuration } from "../../kernel/duration.js";
import type { PunishmentService } from "../sanctions/punishments.js";
import {
  MessageJudge,
  type MessageVerdict,
  type ModerationPlan,
  type VerdictLookups,
} from "./messageVerdict.js";
import { type ExecutionResult, PlanExecutor } from "./planExecutor.js";
import type { RuleEngine } from "./ruleEngine.js";

/**
 * 群消息审查：判定（`messageVerdict.ts`）→ 建处罚记录 → 处置（`planExecutor.ts`）→ 写审计。
 */

const log = getLogger("message-guard");

/** 处罚原文的最大长度（§B7：只留够审核员判断的片段，少存一点隐私）。 */
export const RAW_MESSAGE_EXCERPT_MAX = 200;

/** 处罚记录里保存的消息原文：压成单行 + 截断。 */
export function rawMessageExcerpt(content: string): string {
  return singleLine(content).slice(0, RAW_MESSAGE_EXCERPT_MAX);
}

export interface MessageGuardResult {
  groupId: string;
  userId: string;
  messageId: string;
  action: ModerationAction;
  matches: readonly RuleMatch[];
  executed: boolean;
  detail: string;
}

export interface MessagePreviewInput {
  groupId: string;
  content: string;
  /** 当作什么时候发的：决定用哪个时段的规则。 */
  at: Date;
  /** 当作刚进群的人。 */
  newcomer: boolean;
  /** 当作统计期内已经违规过几次。 */
  offenses: number;
}

type Hit = Extract<MessageVerdict, { hit: true }>;

export class MessageGuardService {
  private readonly judge: MessageJudge;
  private readonly createPreviewJudge: (person: VerdictLookups) => MessageJudge;
  private readonly executor: PlanExecutor;

  public constructor(
    private readonly api: QQOfficialAPI,
    rules: RuleEngine,
    configStore: GroupConfigStore,
    private readonly auditLog: AuditLog = new AuditLogStore(),
    /** 注入后：审核员及以上的消息豁免判断。 */
    permissions?: PermissionService,
    /** 注入后命中时回一张「处罚通知」卡片；未注入时退化为纯文本警告。 */
    private readonly richMessages?: RichMessageSender,
    /** 处罚记录（§B7）：注入后记录每次实际处罚并推送订阅者，警告卡带申诉按钮（§B8）。 */
    private readonly punishments?: PunishmentService,
    /** 黑名单（§A5 / §B2）：勾选「拉黑」时使用。 */
    blacklist?: BlacklistService,
    /** 进群时间与自己管的群号，供拦广告用。 */
    lookups: Omit<VerdictLookups, "offensesSince"> = {},
  ) {
    this.judge = new MessageJudge(rules, configStore, permissions, {
      ...lookups,
      // 没有处罚记录就数不出第几次，这时不加重
      ...(punishments
        ? {
            offensesSince: (groupId, userId, since) =>
              punishments.offenseTimes(groupId, userId, since),
          }
        : {}),
    });
    // 不带权限：按普通成员算
    this.createPreviewJudge = (person) =>
      new MessageJudge(rules, configStore, undefined, { ...lookups, ...person });
    this.executor = new PlanExecutor(api, blacklist);
  }

  /**
   * 试一试：这句话发到群里会怎么处理。不处罚、不发消息、不写任何记录。
   *
   * 每次都用新的判定器：线上那个会把消息计进刷屏次数。
   */
  public preview({
    groupId,
    content,
    at,
    newcomer,
    offenses,
  }: MessagePreviewInput): MessageVerdict {
    return this.createPreviewJudge({
      joinedAt: () => (newcomer ? at : undefined),
      // 一分钟内的几次只算一次，所以隔开一小时
      offensesSince: () =>
        Array.from(
          { length: offenses },
          (_, index) => new Date(at.getTime() - (index + 1) * 3_600_000),
        ),
    }).judge({ groupId, userId: "", messageId: "", content, receivedAt: at });
  }

  public async handleMessage(message: IncomingMessage): Promise<MessageGuardResult> {
    const { groupId, userId, messageId } = message;
    const verdict = this.judge.judge(message);
    if (!verdict.hit) {
      return {
        groupId,
        userId,
        messageId,
        action: ModerationAction.Allow,
        matches: [],
        executed: false,
        detail: verdict.reason,
      };
    }
    const { action, matches } = verdict;
    log.info("rule matched", {
      groupId,
      userId,
      action,
      rules: matches.map((match) => match.ruleId),
    });

    // §B7：先建处罚记录（拿到短码给申诉按钮用），执行后再回填结果并推送审核员
    const punishmentCode = await this.recordPunishment(message, verdict);
    const { executed, detail } = await this.enforce(
      message,
      verdict,
      punishmentCode,
    );
    this.auditLog.append({
      recordId: randomUUID(),
      groupId,
      actorId: "bot",
      targetUserId: userId,
      action: `moderation:${action}`,
      status: executed ? AuditStatus.Executed : AuditStatus.Pending,
      reason: matches[0]?.reason ?? "",
      createdAt: utcNow(),
    });
    if (punishmentCode !== undefined) {
      // 仅警告的记录只为数次数：不逐条打扰审核员
      await this.punishments?.markExecuted(punishmentCode, detail, {
        notify: hasPenalty(verdict.plan),
      });
    }
    return { groupId, userId, messageId, action, matches, executed, detail };
  }

  /**
   * 有处置动作才记录：纯警告没有可撤销的动作。
   * 开了屡犯加重时，警告也要记，否则数不出这是第几次。
   */
  private async recordPunishment(
    message: IncomingMessage,
    { plan, config, matches, source, escalation, tail }: Hit,
  ): Promise<string | undefined> {
    if (
      !this.punishments ||
      tail ||
      !(hasPenalty(plan) || escalation)
    ) {
      return undefined;
    }
    const record = await this.punishments.create({
      groupId: message.groupId,
      userId: message.userId,
      actorId: "bot",
      source,
      ruleReason:
        (matches[0]?.reason ?? "") +
        (escalation
          ? `（${config.escalationDays} 天内第 ${escalation.level} 次）`
          : ""),
      messageId: message.messageId,
      // 只有本群开启了消息保留才落库原文（默认 0 = 不保存，隐私优先；`-1` = 永久保留）
      ...(config.rawMessageRetentionDays !== 0
        ? { messageExcerpt: rawMessageExcerpt(message.content) }
        : {}),
      actions: {
        recalled: plan.recall,
        muted: plan.mute,
        muteDurationSeconds: plan.mute ? plan.muteDurationSeconds : 0,
        kicked: plan.kick,
        blacklist: plan.blacklist ? "group" : "",
      },
    });
    return record.recordId;
  }

  private async enforce(
    message: IncomingMessage,
    verdict: Hit,
    punishmentCode: string | undefined,
  ): Promise<ExecutionResult> {
    const { action, plan } = verdict;
    if (action === ModerationAction.Review) {
      return { executed: false, detail: "queued_for_review" };
    }
    return this.executor.execute(plan, message, () =>
      this.sendWarning(message, verdict, punishmentCode),
    );
  }

  private async sendWarning(
    { groupId, userId, messageId }: IncomingMessage,
    verdict: Hit,
    punishmentCode: string | undefined,
  ): Promise<void> {
    const { warningMessage } = verdict.config;
    if (!this.richMessages) {
      await this.api.sendGroupMessage(groupId, warningMessage, messageId);
      return;
    }
    await this.richMessages.replyToGroup(
      groupId,
      punishmentNotice(userId, verdict, punishmentCode),
      { msgId: messageId },
    );
  }
}

/**
 * 群里的「处罚通知」卡片：首行 @ 当事人，正文是处理动作与群规则文案。
 *
 * §隐私口径（2026-09-26 用户确认）：群里任何人可见，所以**不写命中的具体规则**
 * （关键词 / 正则都算隐私，刷屏 / 链接这类只写类别），也**不带消息原文**；这两样只出现在私信卡片里。
 */
function punishmentNotice(
  userId: string,
  { plan, config, kinds, escalation }: Hit,
  punishmentCode: string | undefined,
): RichMessage {
  return renderCard({
    title: "处罚通知",
    lines: [
      `<@!${userId}>`,
      ...(kinds.length > 0 ? [`**原因**：${kinds.join("、")}`] : []),
      `**处理**：${describePlan(plan)}`,
      ...(escalation
        ? [`**累计**：${config.escalationDays} 天内第 ${escalation.level} 次`]
        : []),
      `**群规则**：${config.warningMessage}`,
    ],
    ...(punishmentCode
      ? {
          rows: [[appealButton(userId, punishmentCode)]],
          // §B8 真机结论：成员**被禁言时无法在群里点任何按钮**（客户端直接拦），
          // 所以群里那张卡必须同时给出「私聊机器人」的申诉入口，否则当事人无路可走。
          footer: [
            `点击下方按钮或私聊机器人发送  /appeal #${punishmentCode} <理由>  即可申诉`,
          ],
        }
      : {}),
  });
}

/** 「我要申诉」按钮（§B8）：只有当事人能点。 */
function appealButton(userId: string, punishmentCode: string): CardButton {
  return {
    id: "appeal",
    label: "我要申诉",
    style: 1,
    callbackData: encodeCallback("appeal", "new", punishmentCode),
    // 这是**群内**卡片，指定用户才有效；别把这条经验照搬到私信卡片——
    // 私信上指定用户会被客户端误判「无权限操作」。
    permission: { type: 0, specifyUserIds: [userId] },
    unsupportTips: "当前 QQ 版本不支持按钮，请私聊机器人再试",
  };
}

/** 除了警告，还有没有别的处理。 */
function hasPenalty(plan: ModerationPlan): boolean {
  return plan.recall || plan.mute || plan.kick || plan.blacklist;
}

/** 把计划里的动作写成一行中文。 */
export function describePlan(plan: ModerationPlan): string {
  const parts = [
    ...(plan.recall ? ["撤回消息"] : []),
    ...(plan.mute ? [`禁言 ${formatDuration(plan.muteDurationSeconds)}`] : []),
    ...(plan.kick ? ["移出群"] : []),
    ...(plan.blacklist ? ["拉黑（本群）"] : []),
  ];
  return parts.length > 0 ? parts.join(" + ") : "仅警告";
}
