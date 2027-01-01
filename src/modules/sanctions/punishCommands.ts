import { extractPageToken } from "../../bot/callbackData.js";
import { resolveGroupScope } from "../../bot/groupScope.js";
import {
  cardFromText,
  type CardResult,
  type CommandResult,
  formatError,
  normalize,
  parseDuration,
} from "../../bot/commandKit.js";
import { PermissionLevel } from "../../kernel/enums.js";
import type { SanctionsContext } from "./context.js";
import {
  adjustmentDenial,
  adjustPunishment,
  type PunishmentAdjustment,
} from "./punishActions.js";
import {
  muteOptionsCard,
  PUNISH_USAGE,
  punishDenial,
  punishDetailCard,
  punishListCard,
  receiptCard,
} from "./punishCards.js";

/**
 * `/punish` 指令与 `cb:punish:*` 按钮（§B7）。
 *
 * 处罚通知是私信卡片，按钮走回调；指令是「按钮不可用 / 想复制粘贴」时的等价入口。
 * 两者翻译成同一种调整动作，权限都是该群审核员及以上。
 */

const LIST_WORDS = new Set(["", "list", "列表"]);

/** 优先当作动作解析的词：处罚短码恰好与它们相同时，也不当短码看。 */
const RESERVED_WORDS = new Set(["release", "mute", "kick", "blacklist"]);

/** `/punish ...` 指令入口。 */
export async function handlePunish(
  ctx: SanctionsContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  const punishments = ctx.punishments;
  if (!punishments) {
    return failure("处罚记录服务未启用。");
  }
  const action = normalize(parts[1]);
  if (LIST_WORDS.has(action)) {
    const scope = resolveGroupScope(ctx.helpers, {
      groupId,
      userId,
      args: parts.slice(2),
      level: PermissionLevel.Moderator,
      title: "处罚记录",
      command: "/punish list",
      intro: () => "请选择要查看处罚记录的群：",
    });
    if (scope.kind === "card") {
      return scope.card;
    }
    const targetGroupId =
      scope.kind === "group"
        ? scope.groupId
        : ctx.helpers.resolveTargetGroupId(
            groupId,
            groupId ? undefined : parts[2],
          );
    if (!targetGroupId) {
      return failure(
        `该指令需要在群内使用，或在私信中提供群号 / #群短码。\n\n${PUNISH_USAGE}`,
      );
    }
    const denied = punishDenial(ctx, targetGroupId, userId);
    return denied
      ? failure(denied)
      : punishListCard(
          ctx,
          punishments,
          targetGroupId,
          extractPageToken(parts).page,
        );
  }

  // `/punish <#处罚短码>`：直接看详情
  const direct = RESERVED_WORDS.has(action)
    ? undefined
    : punishments.get(parts[1]);
  if (direct) {
    return punishDetailCard(ctx, direct, userId, groupId !== undefined);
  }

  const record = punishments.get(parts[2]);
  if (!record) {
    return failure(
      `未找到处罚记录：${parts[2] ?? "（缺参数）"}\n\n${PUNISH_USAGE}`,
    );
  }
  const denied = punishDenial(ctx, record.groupId, userId);
  if (denied) {
    return failure(denied);
  }
  const parsed = parseAdjustment(action, parts.slice(3));
  if ("error" in parsed) {
    return failure(parsed.error);
  }
  const globalDenied = adjustmentDenial(ctx, parsed, userId);
  if (globalDenied) {
    return failure(globalDenied);
  }
  const outcome = await adjustPunishment(
    ctx,
    punishments,
    record,
    userId,
    parsed,
  );
  if (!outcome) {
    return failure("未找到该处罚记录。");
  }
  return receiptCard(
    ctx,
    outcome.record,
    outcome.title,
    outcome.text,
    groupId !== undefined,
  );
}

/** 指令动作词 + 短码后面的参数 → 调整动作。 */
function parseAdjustment(
  action: string,
  args: readonly string[],
): PunishmentAdjustment | { error: string } {
  switch (action) {
    case "release":
    case "解除":
      return { kind: "release", note: args.join(" ") };
    case "mute":
    case "禁言":
      if (args[0] === undefined) {
        return { error: PUNISH_USAGE };
      }
      try {
        return { kind: "mute", seconds: parseDuration(args[0]) };
      } catch (error) {
        return { error: formatError(error) };
      }
    case "kick":
    case "踢出":
    case "移出群":
      return { kind: "kick" };
    case "blacklist":
    case "拉黑": {
      const isGlobal = args[0] === "全局" || args[0] === "global";
      const reason = args.slice(isGlobal ? 1 : 0).join(" ");
      return {
        kind: "blacklist",
        scope: isGlobal ? "global" : "group",
        // 没写理由就不传，由服务补上「处罚 #短码」
        ...(reason ? { reason } : {}),
      };
    }
    default:
      return { error: PUNISH_USAGE };
  }
}

/**
 * `cb:punish:*` 回调入口。
 *
 * 每次点击都**重新鉴权**（不能信按钮），结果卡发回点击所在会话（`replyGroupId`，私信为空）。
 */
export async function punishCallbackCard(
  ctx: SanctionsContext,
  action: string,
  args: readonly string[],
  userId: string,
  replyGroupId?: string,
): Promise<CardResult | undefined> {
  const punishments = ctx.punishments;
  if (!punishments) {
    return noticeCard("处罚记录服务未启用。");
  }
  if (action === "list") {
    const [targetGroupId, page] = args;
    if (!targetGroupId) {
      return undefined;
    }
    const denied = punishDenial(ctx, targetGroupId, userId);
    return denied
      ? noticeCard(denied)
      : punishListCard(
          ctx,
          punishments,
          targetGroupId,
          Number.parseInt(page ?? "1", 10) || 1,
        );
  }

  const [code, option] = args;
  const record = punishments.get(code);
  if (!record) {
    return noticeCard(`未找到处罚记录：#${code ?? ""}`);
  }
  const denied = punishDenial(ctx, record.groupId, userId);
  if (denied) {
    return noticeCard(denied);
  }
  if (action === "view") {
    return punishDetailCard(ctx, record, userId, replyGroupId !== undefined);
  }
  if (action === "mute") {
    return muteOptionsCard(ctx, record);
  }
  const adjustment = callbackAdjustment(action, option);
  if (!adjustment) {
    return undefined;
  }
  const globalDenied = adjustmentDenial(ctx, adjustment, userId);
  if (globalDenied) {
    return noticeCard(globalDenied);
  }
  const outcome = await adjustPunishment(
    ctx,
    punishments,
    record,
    userId,
    adjustment,
  );
  return (
    outcome &&
    receiptCard(
      ctx,
      outcome.record,
      outcome.title,
      outcome.text,
      replyGroupId !== undefined,
    )
  );
}

function callbackAdjustment(
  action: string,
  option: string | undefined,
): PunishmentAdjustment | undefined {
  switch (action) {
    case "release":
      return { kind: "release" };
    case "setmute": {
      const seconds = Number.parseInt(option ?? "", 10);
      return seconds >= 0 ? { kind: "mute", seconds } : undefined;
    }
    case "kick":
      return { kind: "kick" };
    case "blacklist":
      return {
        kind: "blacklist",
        scope: option === "global" ? "global" : "group",
      };
    default:
      return undefined;
  }
}

function noticeCard(text: string): CardResult {
  return cardFromText("处罚记录", text);
}

function failure(text: string): CommandResult {
  return { ok: false, text };
}
