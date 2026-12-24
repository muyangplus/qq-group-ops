import { extractPageToken } from "../../bot/callbackData.js";
import {
  type CardResult,
  type CommandResult,
  formatError,
  isGlobalTarget,
  normalize,
} from "../../bot/commandKit.js";
import { resolveGroupScope } from "../../bot/groupScope.js";
import { PermissionLevel, PlatformLevel } from "../../kernel/enums.js";
import {
  EXPIRY_DAYS_ERROR,
  expiryAfterDays,
  isExpiryDays,
  parseDaysToken,
} from "../../kernel/expiry.js";
import type { BlacklistService } from "./blacklist.js";
import {
  BLACKLIST_USAGE,
  blacklistCard,
  blacklistDenial,
  blacklistDeniedCard,
  blacklistDisabledCard,
  blacklistTarget,
  type BlacklistTarget,
} from "./blacklistCard.js";
import type { BlacklistContext } from "./context.js";

/**
 * `/blacklist` 指令与「解除」按钮（§A5）。
 *
 * - **本群黑名单**：审核员及以上可增删（命中后该群入群申请直接拒绝、已在群内踢出）；
 * - **全局黑名单**：仅全局超管可增删（影响机器人**所有已绑定群**）。
 */

const LIST_WORDS = new Set(["", "list", "列表"]);
const ADD_WORDS = new Set(["add", "添加"]);
const REMOVE_WORDS = new Set(["del", "delete", "remove", "删除", "解除"]);

export async function handleBlacklist(
  ctx: BlacklistContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  if (!ctx.blacklist) {
    return failure("黑名单服务未启用。");
  }
  const action = normalize(parts[1]);
  if (LIST_WORDS.has(action)) {
    return listEntries(ctx, groupId, userId, parts);
  }
  if (ADD_WORDS.has(action)) {
    return addEntry(ctx, ctx.blacklist, groupId, userId, parts.slice(2));
  }
  if (REMOVE_WORDS.has(action)) {
    return removeEntry(ctx, ctx.blacklist, groupId, userId, parts.slice(2));
  }
  return failure(BLACKLIST_USAGE);
}

/** `[list] [全局|群号] [+页码]`；私信里没写时，全局超管看全局，其他人看自己管的群。 */
function listEntries(
  ctx: BlacklistContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): CardResult {
  const args = parts.slice(2);
  const { page } = extractPageToken(parts);
  if (groupId || isGlobalTarget(args[0])) {
    const target = blacklistTarget(isGlobalTarget(args[0]), groupId);
    return blacklistCard(ctx, target, page, userId);
  }
  const named = ctx.helpers.resolveTargetGroupId(undefined, args[0]);
  if (named !== undefined) {
    return blacklistCard(ctx, blacklistTarget(false, named), page, userId);
  }
  if (!ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)) {
    const scope = resolveGroupScope(ctx.helpers, {
      groupId,
      userId,
      args,
      level: PermissionLevel.Moderator,
      title: "黑名单",
      command: "/blacklist list",
      intro: () => "请选择要查看黑名单的群：",
    });
    if (scope.kind === "card") {
      return scope.card;
    }
    if (scope.kind === "group") {
      const target = blacklistTarget(false, scope.groupId);
      return blacklistCard(ctx, target, page, userId);
    }
  }
  return blacklistCard(ctx, blacklistTarget(true, undefined), page, userId);
}

/** `add [全局] <用户> [30天] [原因]` */
async function addEntry(
  ctx: BlacklistContext,
  blacklist: BlacklistService,
  groupId: string | undefined,
  userId: string,
  args: readonly string[],
): Promise<CommandResult> {
  const isGlobal = isGlobalTarget(args[0]);
  const [rawUser, ...rest] = isGlobal ? args.slice(1) : args;
  const days = parseDaysToken(rest[0]);
  if (days !== undefined && !isExpiryDays(days)) {
    return failure(EXPIRY_DAYS_ERROR);
  }
  const reason = days === undefined ? rest : rest.slice(1);
  const resolved = resolveEdit(ctx, isGlobal, groupId, userId, rawUser, "添加");
  if ("error" in resolved) {
    return failure(resolved.error);
  }
  const { target, targetUserId } = resolved;
  const result = await blacklist.add({
    ...target,
    userId: targetUserId,
    actorId: userId,
    reason: reason.join(" "),
    source: "manual",
    expiresAt: expiryAfterDays(days),
  });
  return blacklistCard(
    ctx,
    target,
    1,
    userId,
    `${ctx.helpers.mention(groupId, userId)}${result.detail}`,
  );
}

/** `del <用户> [全局]`，也接受 `del 全局 <用户>`。 */
async function removeEntry(
  ctx: BlacklistContext,
  blacklist: BlacklistService,
  groupId: string | undefined,
  userId: string,
  args: readonly string[],
): Promise<CommandResult> {
  const globalFirst = isGlobalTarget(args[0]);
  const isGlobal = globalFirst || isGlobalTarget(args[1]);
  const rawUser = globalFirst ? args[1] : args[0];
  const resolved = resolveEdit(ctx, isGlobal, groupId, userId, rawUser, "解除");
  if ("error" in resolved) {
    return failure(resolved.error);
  }
  const { target, targetUserId } = resolved;
  const removed = await blacklist.remove(
    target.scope,
    target.groupId,
    targetUserId,
    userId,
  );
  return blacklistCard(
    ctx,
    target,
    1,
    userId,
    `${ctx.helpers.mention(groupId, userId)}${removalText(removed)}`,
  );
}

/** 增删共同的前置检查：本群名单只能在群内改 → 解析用户 → 校验权限。 */
function resolveEdit(
  ctx: BlacklistContext,
  isGlobal: boolean,
  groupId: string | undefined,
  userId: string,
  rawUser: string | undefined,
  verb: "添加" | "解除",
): { target: BlacklistTarget; targetUserId: string } | { error: string } {
  if (!isGlobal && !groupId) {
    return { error: `本群黑名单需要在群内${verb}。\n\n${BLACKLIST_USAGE}` };
  }
  const targetUserId = ctx.helpers.resolveUserId(rawUser);
  if (!targetUserId) {
    return { error: BLACKLIST_USAGE };
  }
  const target = blacklistTarget(isGlobal, groupId);
  const denied = blacklistDenial(ctx, target, userId);
  return denied ? { error: denied } : { target, targetUserId };
}

/** 「解除N」按钮：解除后回到原来那一页。 */
export async function blacklistDeleteCard(
  ctx: BlacklistContext,
  input: {
    target: BlacklistTarget;
    targetUserId: string;
    page: number;
    viewerId: string;
    replyGroupId?: string | undefined;
  },
): Promise<CardResult> {
  const { target, targetUserId, page, viewerId, replyGroupId } = input;
  if (!ctx.blacklist) {
    return blacklistDisabledCard();
  }
  const denied = blacklistDenial(ctx, target, viewerId);
  if (denied) {
    return blacklistDeniedCard(denied);
  }
  let outcome: string;
  try {
    outcome = removalText(
      await ctx.blacklist.remove(
        target.scope,
        target.groupId,
        targetUserId,
        viewerId,
      ),
    );
  } catch (error) {
    outcome = `解除失败：${formatError(error)}`;
  }
  return blacklistCard(
    ctx,
    target,
    page,
    viewerId,
    `${ctx.helpers.mention(replyGroupId, viewerId)}${outcome}`,
  );
}

function removalText(removed: boolean): string {
  return removed ? "已解除黑名单。" : "该成员本来就不在黑名单里。";
}

function failure(text: string): CommandResult {
  return { ok: false, text };
}
