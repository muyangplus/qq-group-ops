import { renderCard } from "../../bot/cardTemplate.js";
import type { RichMessage, RichMessageSender } from "../../bot/richMessages.js";
import { PermissionLevel } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import type { DisplayNameService } from "../identity/displayNames.js";
import type { IdentityMapService } from "../identity/identityMap.js";
import {
  buildJoinRequestCard,
  type JoinRequestDecision,
} from "../join/joinRequestCard.js";
import {
  evaluateConfiguredJoinRules,
  type JoinRuleEvaluator,
} from "../join/joinRules.js";
import type { MemberChangeService } from "../join/memberChanges.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { GroupConfigStore } from "../rules/groupConfig.js";
import type { NotificationAudience } from "./notificationAudience.js";
import type { CardDelivery } from "./notificationDelivery.js";
import { emptySummary, tallySummary } from "./pushService.js";

const log = getLogger("notifications");

export interface JoinRequestPush {
  groupId: string;
  requestId: string;
  userId: string;
  reason: string;
  /** 申请人昵称（官方 `username`）。 */
  applicantName?: string | undefined;
  /** 管理员问答的题目，仅用于展示。 */
  questions?: readonly string[] | undefined;
  /** 处理结果：默认 `manual`（待审核，带按钮）；自动处理时只通知结果。 */
  decision?: JoinRequestDecision | undefined;
}

export interface NotificationPushResult {
  sent: number;
  failed: number;
  skipped: number;
  /** 本次推送的接收者数量（已订阅且有审批权限）。 */
  recipients: number;
}

export interface NotificationTestResult {
  ok: boolean;
  text: string;
}

export interface JoinRequestNotifierOptions {
  sender: RichMessageSender;
  audience: NotificationAudience;
  delivery: CardDelivery;
  permissions: PermissionService;
  identityMap: IdentityMapService | undefined;
  display: DisplayNameService | undefined;
  /** 与 `joinRules` 一起用于在卡片里附带审核意见。 */
  configStore: GroupConfigStore | undefined;
  joinRules: JoinRuleEvaluator | undefined;
  /** 用于提示「曾离开本群」。 */
  memberChanges: MemberChangeService | undefined;
}

/** 入群申请的私信推送，以及同一条通道的自检卡。 */
export class JoinRequestNotifier {
  public constructor(private readonly options: JoinRequestNotifierOptions) {}

  /**
   * 推送一条入群申请给「订阅了该群 + 在该群有审批权限」的人。
   *
   * 发送失败只记录日志与投递状态，不抛错：申请本身仍在 `/pending` 里。
   */
  public async notify(push: JoinRequestPush): Promise<NotificationPushResult> {
    const { audience, delivery, display, sender } = this.options;
    const { groupId, requestId } = push;
    const recipients = audience.subscribersFor(groupId, "join");
    if (recipients.length === 0) {
      log.debug("no subscribers for join request", { groupId, requestId });
      return { sent: 0, failed: 0, skipped: 0, recipients: 0 };
    }
    const shared = {
      ...push,
      groupLabel: this.groupLabel(groupId),
      requestId: display?.request(requestId) ?? requestId,
      applicantLabel: this.applicantLabel(push.userId),
      left: this.options.memberChanges?.lastDeparture(groupId, push.userId),
      opinion: this.opinionFor(groupId, push.reason),
    };
    const summary = emptySummary(recipients.length);
    for (const recipientId of recipients) {
      const card = buildJoinRequestCard({
        ...shared,
        recipientId,
        // 逐张判断：前一张被平台拒了键盘，后面的就直接不带
        withButtons: sender.keyboardAvailable,
      });
      const outcome = await delivery.deliver({
        groupId,
        topic: "join",
        requestId,
        userId: recipientId,
        card,
        fields: { groupId, requestId },
      });
      tallySummary(summary, outcome);
    }
    const { rateLimited: _unused, ...result } = summary;
    log.info("join request push finished", { groupId, requestId, ...result });
    return result;
  }

  /** `/notify test`：给自己发一张测试卡片，验证推送通道与按钮。 */
  public async sendTest(
    userId: string,
    preferredGroupId?: string,
  ): Promise<NotificationTestResult> {
    const outcome = await this.options.sender.sendToUser(
      userId,
      this.testCard(this.testGroupFor(userId, preferredGroupId)),
    );
    if (!outcome.ok) {
      return {
        ok: false,
        text: `推送测试失败：${outcome.detail}。请确认机器人认证状态与“允许主动发送”开关。`,
      };
    }
    return {
      ok: true,
      text:
        "已发送推送测试卡片，请查看私聊消息。" +
        (outcome.detail ? `（降级为 ${outcome.detail}）` : ""),
    };
  }

  /**
   * 测试卡用哪个群：优先当前群，否则任取一个能审批的群。
   *
   * 没有可用的群也要能自检：测试的是**私聊推送通道**，不依赖具体群
   * （全局超管可能没有被显式授予任何群角色，私聊里也就没有「可审批的群」）。
   */
  private testGroupFor(
    userId: string,
    preferredGroupId: string | undefined,
  ): string | undefined {
    const { permissions } = this.options;
    return preferredGroupId &&
      permissions.meetsInGroup(
        userId,
        preferredGroupId,
        PermissionLevel.GroupAdmin,
      )
      ? preferredGroupId
      : permissions.listReviewableGroups(userId)[0];
  }

  private testCard(groupId: string | undefined): RichMessage {
    const pendingCommand = groupId ? `/pending ${groupId}` : undefined;
    return renderCard({
      title: "推送测试",
      lines: [
        "能看到这张卡片说明入群申请推送通道正常。",
        ...(groupId ? [`- 群：${this.groupLabel(groupId)}`] : []),
        pendingCommand
          ? `- 按钮测试：点击下方按钮会发送 ${pendingCommand}`
          : "- 还没有可审批的群：先在群里把自己设为群管理员或本群超管，才有待审批按钮",
        "",
        "同意 / 拒绝按钮只出现在真实的入群申请卡片上。",
      ],
      ...(pendingCommand && this.options.sender.keyboardAvailable
        ? {
            rows: [
              [
                {
                  id: "pending",
                  label: "查看待审批",
                  style: 1 as const,
                  command: pendingCommand,
                  // 私信卡片不写 specifyUserIds（客户端会误判「无权限操作」）
                  unsupportTips: "当前 QQ 版本不支持按钮",
                },
              ],
            ],
          }
        : {}),
    });
  }

  /** 展示名：优先 DisplayNameService（群号/QQ号/短码），否则回退到绑定号或内部 id。 */
  private groupLabel(groupId: string): string {
    const { display, identityMap } = this.options;
    return (
      display?.group(groupId) ??
      identityMap?.getGroupNumber(groupId) ??
      groupId
    );
  }

  private applicantLabel(userId: string): string {
    const { display, identityMap } = this.options;
    return display?.user(userId) ?? identityMap?.getQq(userId) ?? userId;
  }

  /** 群里开了「附带审核意见」才有内容。 */
  private opinionFor(groupId: string, reason: string): string {
    const { configStore, joinRules } = this.options;
    const config = configStore?.getAt(groupId, new Date());
    if (!config?.joinReviewOpinion || !joinRules) {
      return "";
    }
    return evaluateConfiguredJoinRules(joinRules, config, reason, true).opinion;
  }
}
