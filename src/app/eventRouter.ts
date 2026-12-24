import type { RichMessage } from "../bot/richMessages.js";
import { formatError } from "../kernel/errors.js";
import { ModerationAction, PermissionLevel } from "../kernel/enums.js";
import type {
  GroupMessageEvent,
  InteractionHandler,
  QQEvent,
} from "../kernel/events.js";
import { getLogger } from "../kernel/logger.js";
import { type IncomingMessage, newIncomingMessage } from "../kernel/models.js";
import type { JoinApprovalService } from "../modules/join/joinApproval.js";
import type { JoinAuditService } from "../modules/join/joinAudit.js";
import type { PublicProfileService } from "../modules/identity/publicProfiles.js";
import type { NotificationService } from "../modules/notifications/notifications.js";
import type { MessageGuardService } from "../modules/moderation/messageGuard.js";
import type { CommandService } from "./commandService.js";
import { processJoinRequest } from "./joinRequestIntake.js";

const log = getLogger("event-router");

export interface EventRouterResult {
  kind: "message" | "private_message" | "join_request" | "command" | "interaction";
  action?: ModerationAction;
  executed?: boolean;
  detail?: string;
  ok?: boolean;
  text?: string;
  /** 富回复（Markdown + 按钮）；由 gatewayRunner 交给 RichMessageSender 发送。 */
  rich?: RichMessage | undefined;
  /**
   * §B4 群内静默：`true` 时 `gatewayRunner` **不往群里发任何消息**。
   *
   * 用于「结果只能私信」的动作（群里报名 / 取消报名）：结果由 handler 私信发出，
   * 群里连「原因已私信」都不发。
   */
  silent?: boolean | undefined;
  /**
   * §F1：`true` 时群内回复**不自动 @ 发起人**（仅 `test` 模块使用）。
   * 默认由 `gatewayRunner` 在卡片首行加 `<@!发起人>`。
   */
  noMention?: boolean | undefined;
}

/**
 * 群里「谁能触发响应」的档位判定（ADR-0074）。
 *
 * 只用到这两个方法，`PermissionService` 天然满足这个形状；用结构类型注入，
 * 单测不必造一份完整的权限服务。
 */
export interface GroupLevelGate {
  meetsInGroup(userId: string, groupId: string, level: PermissionLevel): boolean;
  levelFor(userId: string, groupId: string): PermissionLevel;
}

export class EventRouter {
  public constructor(
    private readonly messageGuard: MessageGuardService,
    /**
     * 群里响应门槛（ADR-0074）：**必填**。
     *
     * 缺省会让「审核员以下也能触发回复」的旧行为悄悄回来 —— 而这类「忘接线 = 静默降级」
     * 正是包安装器踩过的坑（ADR-0073：替换根漏传、照常报成功），所以这里不留缺省值。
     */
    private readonly permissions: GroupLevelGate,
    private readonly joinAudit: JoinAuditService,
    private readonly commands: CommandService,
    private readonly joinApproval?: JoinApprovalService,
    private readonly notifications?: NotificationService,
    private readonly interactionHandler?: InteractionHandler,
    /** 顺手记下事件里的昵称 / 头像，给管理后台展示。 */
    private readonly publicProfiles?: PublicProfileService,
  ) {}

  private observeProfile(event: QQEvent): void {
    if (event.type === "join_request") {
      this.publicProfiles?.observe(event.userId, { nickname: event.applicantName });
    } else if (event.type === "group_message" || event.type === "private_message") {
      this.publicProfiles?.observe(event.userId, event);
    }
  }

  public async handle(event: QQEvent): Promise<EventRouterResult> {
    log.debug("route", {
      type: event.type,
      userId: event.userId,
      ...("groupId" in event ? { groupId: event.groupId } : {}),
    });
    this.observeProfile(event);
    switch (event.type) {
      case "group_message": {
        const content = event.content.trim();
        if (content.length === 0 && event.mentioned !== true) {
          // ⚠️ 只有**真的 @ 了机器人**才算「空 @机器人」：
          // 全量消息模式下图片 / 文件 / 语音的正文就是空的，之前会被当成空 @ 回一张常用菜单 ——
          // 一次发 N 张图片 = N 张菜单卡 + @ 用户 N 次（真机反馈 2026-10-12）。
          // 没 @ 也不是指令的消息：一条都不回，只查刷屏和分享卡片（两项默认都关）。
          const reviewed = await this.messageGuard.handleMessage(toIncoming(event));
          if (reviewed.matches.length > 0) {
            return {
              kind: "message",
              action: reviewed.action,
              executed: reviewed.executed,
              detail: reviewed.detail,
            };
          }
          log.debug("empty group message ignored (bot not mentioned)", {
            groupId: event.groupId,
            userId: event.userId,
          });
          return {
            kind: "message",
            action: ModerationAction.Allow,
            executed: false,
            detail: "empty_not_mentioned",
          };
        }
        // ADR-0074：群里**只有本群审核员（120）及以上**的消息会被响应。
        // 审核员以下的任何消息（`/指令`、`@机器人`、普通发言）**一条都不回**，也不回
        // 「权限不足」—— 级别不够就是**不允许使用**，静默即可（用户口径 2026-10-15）。
        // 但**审查照旧**：关键词 / 正则命中仍要处置（撤回 / 禁言 / 处罚卡），那是机器人的本职，
        // 不是「响应消息」。判据放在指令分发**之前**，所以下面的路径天然只服务审核员及以上。
        if (
          !this.permissions.meetsInGroup(
            event.userId,
            event.groupId,
            PermissionLevel.Moderator,
          )
        ) {
          const reviewed = await this.messageGuard.handleMessage(toIncoming(event));
          log.debug("group message from below-moderator: reviewed only", {
            groupId: event.groupId,
            userId: event.userId,
            level: this.permissions.levelFor(event.userId, event.groupId),
            mentioned: event.mentioned === true,
            action: reviewed.action,
            executed: reviewed.executed,
            detail: reviewed.detail,
          });
          return {
            kind: "message",
            action: reviewed.action,
            executed: reviewed.executed,
            detail: reviewed.detail,
          };
        }
        if (content.startsWith("/")) {
          const commandResult = await this.commands.handle(
            event.groupId,
            event.userId,
            content,
          );
          return {
            kind: "command",
            ok: commandResult.ok,
            text: commandResult.text,
            rich: commandResult.rich,
            silent: commandResult.silent,
            noMention: commandResult.noMention,
          };
        }
        const result = await this.messageGuard.handleMessage(toIncoming(event));
        // 「绑定提醒」就是常用菜单（未绑定用户那张卡里带「请执行 /bind qq」）。
        // 触发条件（用户 2026-10-12 口径「非 @机器人 只响应 /指令」）：
        // ① **真的 @ 了机器人**（`mentioned`）—— 群里普通发言、全量模式下的图片都不算；
        // ② 这条消息**没有被别的路径回复**（命中规则会回处罚通知）→ 不再叠一张菜单（避免多卡刷屏）。
        if (event.mentioned === true && result.matches.length === 0) {
          const menuResult = await this.commands.handle(
            event.groupId,
            event.userId,
            "/menu",
          );
          return {
            kind: "command",
            ok: menuResult.ok,
            text: menuResult.text,
            rich: menuResult.rich,
          };
        }
        return {
          kind: "message",
          action: result.action,
          executed: result.executed,
          detail: result.detail,
        };
      }
      case "join_request": {
        try {
          log.debug("join request received", {
            groupId: event.groupId,
            requestId: event.requestId,
            hasReason: Boolean(event.reason),
            reasonLength: event.reason?.length ?? 0,
            verifyMethod: event.verifyMethod,
            applySource: event.applySource,
          });
          // 事件可能重投：已经记录过的申请不再重复写入，但仍可补一次推送（投递表去重）。
          if (!this.joinAudit.has(event.requestId)) {
            this.joinAudit.submit(
              event.groupId,
              event.userId,
              event.reason ?? "",
              event.requestId,
            );
          }
          const action = await processJoinRequest(
            this.joinApproval,
            this.notifications,
            {
              groupId: event.groupId,
              requestId: event.requestId,
              userId: event.userId,
              reason: event.reason ?? "",
              applicantName: event.applicantName,
              questions: event.questions,
            },
            { answerMayBeMissing: event.applySource === "invited" },
          );
          return {
            kind: "join_request",
            ok: true,
            detail:
              action === "approve"
                ? "auto_approved"
                : action === "reject"
                  ? "auto_rejected"
                  : "queued",
          };
        } catch (error) {
          return { kind: "join_request", ok: false, detail: String(error) };
        }
      }
      case "private_message": {
        const content = event.content.trim();
        if (content.startsWith("/")) {
          const result = await this.commands.handle(
            undefined,
            event.userId,
            content,
          );
          return {
            kind: "private_message",
            ok: result.ok,
            text: result.text,
            rich: result.rich,
          };
        }
        if (content.length === 0) {
          // 私信空正文（图片 / 文件 / 语音）：**不在这里回菜单** —— 否则连发 N 张图会回 N 张卡。
          // 改由 `gatewayRunner` 的「首次私信」那一次推送负责：第一次私信只推一张常用菜单
          // （未绑定用户那张卡自带绑定提示），之后不再打扰。
          return { kind: "private_message", ok: true, text: "" };
        }
        // 指令之外的话先找常见问答；没找到就保持安静（首次私信由 `gatewayRunner` 补菜单）
        const answer = this.commands.answerPrivate(content);
        return {
          kind: "private_message",
          ok: true,
          text: answer?.text ?? "",
          rich: answer,
        };
      }
      case "admin_command": {
        const result = await this.commands.handle(
          event.groupId,
          event.userId,
          event.text,
        );
        return {
          kind: "command",
          ok: result.ok,
          text: result.text,
          rich: result.rich,
          silent: result.silent,
          noMention: result.noMention,
        };
      }
      case "interaction": {
        // 互动事件由处理器自己回包并回复（没有更新原消息的接口），这里只记录结果
        if (!this.interactionHandler) {
          log.debug("interaction ignored: no handler", {
            interactionType: event.interactionType,
          });
          return { kind: "interaction", ok: true, detail: "no_handler" };
        }
        try {
          const outcome = await this.interactionHandler.handle(event);
          log.debug("interaction handled", {
            interactionType: event.interactionType,
            handled: outcome.handled,
            detail: outcome.detail,
          });
          return {
            kind: "interaction",
            ok: outcome.handled,
            detail: outcome.detail,
          };
        } catch (error) {
          log.warn("interaction handler failed", {
            interactionType: event.interactionType,
            error: formatError(error),
          });
          return { kind: "interaction", ok: false, detail: String(error) };
        }
      }
    }
  }
}

function toIncoming(event: GroupMessageEvent): IncomingMessage {
  const { groupId, userId, messageId, content } = event;
  const { sentAt, fromStaff, cards, forwardedTexts } = event;
  return newIncomingMessage(groupId, userId, messageId, content, {
    sentAt,
    fromStaff,
    cards,
    forwardedTexts,
  });
}
