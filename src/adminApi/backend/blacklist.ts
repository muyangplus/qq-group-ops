import { expiryAfterDays } from "../../kernel/expiry.js";
import { getLogger } from "../../kernel/logger.js";
import type { BlacklistService } from "../../modules/blacklist/blacklist.js";
import type { BlacklistEntry } from "../../modules/blacklist/blacklistRepository.js";
import type {
  AdminApiBlacklistEntry,
  AdminApiBlacklistReaders,
  AdminApiBlacklistWriters,
} from "../contract/index.js";
import type { AdminApiEntities } from "../entityRef.js";
import { requireService, truncate, type AdminApiBackendContext } from "./context.js";

const log = getLogger("admin-api");

export function createBlacklistBackend(
  ctx: AdminApiBackendContext,
): AdminApiBlacklistReaders & AdminApiBlacklistWriters {
  const {
    deps,
    entities,
    audit,
    requireGroupModerator,
    requireGlobalSuperAdmin,
    resolveUser,
  } = ctx;

  const requireBlacklist = (): BlacklistService =>
    requireService(
      deps.blacklist,
      "黑名单数据源不可用（只读巡检模式 / 缺少数据库）。",
    );

  /** 门槛：本群审核员 120 / 全局平台超管 240。返回落库的群 id（全局为空串）。 */
  const requireTarget = (
    input: {
      scope: "group" | "global";
      groupId?: string | undefined;
      actorId: string;
    },
    verb: "加入" | "解除",
  ): string => {
    if (input.scope === "global") {
      requireGlobalSuperAdmin(input.actorId, `${verb}全局黑名单`);
      return "";
    }
    const groupId = input.groupId ?? "";
    requireGroupModerator(input.actorId, groupId, `${verb}本群黑名单`);
    return groupId;
  };

  return {
    blacklist: async (groupId, options) => {
      const service = requireBlacklist();
      return {
        groupId,
        group: entities.group(groupId),
        entries: service.entriesForGroup(groupId).map((entry) => blacklistItemOf(entry, entities)),
        globalEntries: options.includeGlobal
          ? service.globalEntries().map((entry) => blacklistItemOf(entry, entities))
          : [],
        globalVisible: options.includeGlobal,
      };
    },

    addBlacklist: async (input) => {
      const service = requireBlacklist();
      const { scope } = input;
      const groupId = requireTarget(input, "加入");
      const userId = resolveUser(input.userId);
      const result = await service.add({
        scope,
        groupId,
        userId,
        actorId: input.actorId,
        ...(input.reason ? { reason: input.reason } : {}),
        source: "manual",
        expiresAt: expiryAfterDays(input.days),
      });
      audit({
        groupId,
        actorId: input.actorId,
        action: "admin_api:blacklist_add",
        reason: `黑名单(${scope}) 加入 ${userId}：${truncate(result.detail, 120)}`,
        targetUserId: userId,
      });
      log.info("admin api added blacklist entry", {
        scope,
        groupId,
        actorId: input.actorId,
        kicked: result.kicked.length,
      });
      return {
        action: "add",
        ok: result.ok,
        message: `${result.detail}。`,
        scope,
        groupId,
        userId,
        kickedGroups: result.kicked.length,
      };
    },

    removeBlacklist: async (input) => {
      const service = requireBlacklist();
      const { scope } = input;
      const groupId = requireTarget(input, "解除");
      const removed = await service.remove(
        scope,
        groupId,
        input.userId,
        input.actorId,
      );
      audit({
        groupId,
        actorId: input.actorId,
        action: "admin_api:blacklist_remove",
        ok: removed,
        reason: removed
          ? `黑名单(${scope}) 解除 ${input.userId}`
          : `黑名单(${scope}) 中不存在 ${input.userId}`,
        targetUserId: input.userId,
      });
      return {
        action: "remove",
        ok: removed,
        message: removed ? "已解除黑名单。" : "该用户不在此黑名单中。",
        scope,
        groupId,
        userId: input.userId,
        kickedGroups: 0,
      };
    },
  };
}

/** 黑名单条目 → API 形状。 */
export function blacklistItemOf(
  entry: BlacklistEntry,
  entities: AdminApiEntities,
): AdminApiBlacklistEntry {
  return {
    scope: entry.scope,
    groupId: entry.groupId,
    ...(entry.scope === "group" ? { group: entities.group(entry.groupId) } : {}),
    userId: entry.userId,
    user: entities.user(entry.userId),
    reason: entry.reason,
    actorId: entry.actorId,
    actor: entities.user(entry.actorId),
    source: entry.source,
    createdAt: entry.createdAt.toISOString(),
    ...(entry.expiresAt ? { expiresAt: entry.expiresAt.toISOString() } : {}),
  };
}
