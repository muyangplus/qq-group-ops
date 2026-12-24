import type { EventGateway } from "../infra/qq/eventGateway.js";
import { isRateLimitedError } from "../infra/qq/qqOfficial.js";
import { PlatformLevel } from "../kernel/enums.js";
import { getLogger } from "../kernel/logger.js";
import type { Runtime } from "./runtimeTypes.js";
import type { QQEvent } from "../kernel/events.js";
import { RecentIds } from "../kernel/recentIds.js";
import { withGroupMention } from "../bot/groupMention.js";
import type { RichMessage } from "../bot/richMessages.js";

const log = getLogger("gateway-runner");

/**
 * 事件发起人是不是平台超管。
 *
 * 停机静默（ADR-0070）期间**只有超管的事件会被处理** —— 否则超管没法用 `/start` 恢复；
 * 出站还有第二道守卫（`RichMessageSender.sendGuard`）：群聊一律不发、私信只发给超管。
 */
function isSuperAdminEvent(runtime: Runtime, event: QQEvent): boolean {
  const userId = "userId" in event ? event.userId : undefined;
  return (
    typeof userId === "string" &&
    userId.length > 0 &&
    runtime.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)
  );
}

/** 记住最近多少条事件：平台重复推送隔得不久，够用了。 */
const RECENT_EVENTS = 2_000;

/**
 * 平台把同一件事又推了一遍：再处理一次会重复回复、重复处罚。
 *
 * 入群申请不在这里挡：重推时要补发上次没发出去的通知（见 `joinRequestIntake.ts`）。
 */
function isRepeated(seen: RecentIds, event: QQEvent): boolean {
  switch (event.type) {
    case "interaction":
      return remember(seen, `interaction:${event.interactionId}`);
    case "private_message":
      return remember(seen, `private:${event.messageId}`);
    case "group_message": {
      const id = `group:${event.groupId}:${event.messageId}`;
      // 开了「接收所有消息」的群，同一条可能先当普通消息推来、再当 @ 机器人推来：后者不能丢
      if (event.mentioned === true) {
        seen.add(id);
        return remember(seen, `${id}:mentioned`);
      }
      return remember(seen, id);
    }
    default:
      return false;
  }
}

/** 记下来；之前就有返回 `true`。 */
function remember(seen: RecentIds, id: string): boolean {
  const known = seen.has(id);
  seen.add(id);
  return known;
}

export async function attachGateway(
  runtime: Runtime,
  gateway: EventGateway,
): Promise<void> {
  const seen = new RecentIds(RECENT_EVENTS);
  await gateway.start(async (event) => {
    // 停机静默（ADR-0070）：非超管的事件**完全不处理** —— 不回复、不审核、不推送。
    // 用户口径（2026-10-12）：静默期间「所有群聊 / 私信功能静默」，只有超管仍可用。
    if (runtime.stop.silenced() && !isSuperAdminEvent(runtime, event)) {
      log.debug("event dropped during silence", { type: event.type });
      return;
    }
    if (isRepeated(seen, event)) {
      log.info("repeated event ignored", { type: event.type });
      return;
    }
    const result = await runtime.router.handle(event);
    // 回复用户前先确保本次事件产生的状态变更已落库。
    await runtime.flush();
    /** 这条事件自己产出要发出去的东西（回复 / 卡片）——**一条消息最多一张卡**。 */
    const hasReply =
      (result.kind === "command" || result.kind === "private_message") &&
      Boolean(result.text || result.rich);
    if (hasReply) {
      // §B4 群内静默：结果只私信的动作（群里报名 / 取消报名）由 handler 自己私信，
      // 这里**跳过群回复**——连「原因已私信」都不发。
      if (result.silent === true) {
        log.debug("skipping group reply for silent command", {
          type: event.type,
          ok: result.ok,
        });
      } else {
        // §F1：群内回复由发送层在卡片首行 @ 发起人（test 模块通过 noMention 豁免）。
        await sendReply(runtime, event, result.text ?? "", result.rich, {
          noMention: result.noMention === true,
        });
      }
    }
    // 私信首次交互：**只有这条消息自己什么都没产出**时，才补一次主菜单
    // （未绑定用户那张卡里自带「请执行 /bind qq」提示）。
    // - 一条消息最多一张卡：首次就发 `/help` 时只回 /help 卡，不再叠一张主菜单
    //   （真机反馈 2026-10-12「本来就要发送其他内容时不该再提醒，避免多卡刷屏」）；
    // - 那种情况**不消耗**「首次」标记 —— 用户下次发一条普通消息（或空正文）时再把常用菜单给他。
    const privateUserId =
      event.type === "private_message" ? event.userId : undefined;
    if (!hasReply && privateUserId !== undefined) {
      if (runtime.menuState.claim(privateUserId)) {
        await pushMainMenu(runtime, privateUserId);
      }
    }
  });
}

type ReplyEvent =
  | { type: "private_message"; userId: string; messageId: string }
  | { type: "group_message"; groupId: string; userId: string; messageId: string }
  | { type: "admin_command"; groupId: string; userId: string }
  /** 互动事件由处理器自行回包与回复，这里只是让类型联合完整。 */
  | { type: "interaction" }
  | { type: "join_request" };

/**
 * 发送回复。
 *
 * 有富回复（Markdown + 按钮）时优先走 `RichMessageSender`：先被动回复、失败再降级主动
 * 发送，内部再做「Markdown+按钮 → Markdown → 纯文本」三级降级。
 * 回复失败（限流、被动回复配额耗尽、网络错误）不应该让整个事件处理链抛出异常，
 * 否则 WebSocket 消息处理器会产生未处理拒绝；这里统一降级为日志。
 */
async function sendReply(
  runtime: Runtime,
  event: ReplyEvent,
  text: string,
  rich?: RichMessage | undefined,
  options: { noMention?: boolean | undefined } = {},
): Promise<void> {
  try {
    if (event.type === "private_message") {
      log.debug("sending private reply", {
        userId: event.userId,
        messageId: event.messageId,
        rich: Boolean(rich),
      });
      if (rich) {
        const result = await runtime.richMessages.replyToUser(
          event.userId,
          rich,
          { msgId: event.messageId },
        );
        if (!result.ok) {
          log.warn("rich reply failed", {
            target: "user",
            detail: result.detail,
          });
        }
        return;
      }
      await runtime.api.sendPrivateMessage(
        event.userId,
        text,
        event.messageId,
      );
      return;
    }
    if (event.type === "group_message") {
      const reply =
        rich && options.noMention !== true
          ? withGroupMention(rich, event.userId)
          : rich;
      log.debug("sending command reply", {
        groupId: event.groupId,
        messageId: event.messageId,
        rich: Boolean(reply),
      });
      if (reply) {
        const result = await runtime.richMessages.replyToGroup(
          event.groupId,
          reply,
          { msgId: event.messageId },
        );
        if (!result.ok) {
          log.warn("rich reply failed", {
            target: "group",
            detail: result.detail,
          });
        }
        return;
      }
      await runtime.api.sendGroupMessage(event.groupId, text, event.messageId);
      return;
    }
    if (event.type === "admin_command") {
      const reply =
        rich && options.noMention !== true
          ? withGroupMention(rich, event.userId)
          : rich;
      log.debug("sending admin reply", {
        groupId: event.groupId,
        rich: Boolean(reply),
      });
      if (reply) {
        await runtime.richMessages.sendToGroup(event.groupId, reply);
        return;
      }
      await runtime.api.sendGroupMessage(event.groupId, text);
    }
  } catch (error) {
    log.error("failed to send reply", {
      type: event.type,
      rateLimited: isRateLimitedError(error),
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** 首次私信交互时主动推一次主菜单（失败只记日志，不影响指令回复）。 */
async function pushMainMenu(runtime: Runtime, userId: string): Promise<void> {
  try {
    const menu = runtime.commandService.mainMenu(undefined, userId);
    const result = await runtime.richMessages.sendToUser(userId, menu);
    if (!result.ok) {
      log.warn("failed to push first private menu", {
        userId,
        detail: result.detail,
      });
      return;
    }
    log.debug("first private menu pushed", { userId, mode: result.mode });
  } catch (error) {
    log.error("failed to push first private menu", {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
