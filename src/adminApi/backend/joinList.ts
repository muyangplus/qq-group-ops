import { formatError } from "../../kernel/errors.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import {
  JOIN_LIST_MAX_ENTRIES,
  JOIN_LIST_MAX_KEEP_DAYS,
  type JoinListService,
  type JoinListSummary,
} from "../../modules/join/joinList.js";
import type {
  AdminApiJoinListReaders,
  AdminApiJoinListView,
  AdminApiJoinListWriters,
} from "../contract/index.js";
import { badRequest, notFound } from "../errors.js";
import { requireService, type AdminApiBackendContext } from "./context.js";

/** 入群名单：导入、改删除时间、删除。审计里只写人数和日期，不写姓名。 */
export function createJoinListBackend(
  ctx: AdminApiBackendContext,
): AdminApiJoinListReaders & AdminApiJoinListWriters {
  const { deps, entities, audit, requireGroupAdmin } = ctx;

  const service = (): JoinListService =>
    requireService(deps.joinLists, "入群名单未装配（只读巡检模式）。");

  const viewOf = (
    groupId: string,
    summary: JoinListSummary | undefined,
  ): AdminApiJoinListView => ({
    groupId,
    list: summary
      ? {
          total: summary.total,
          classes: summary.classes,
          uploadedBy: entities.user(summary.uploadedBy),
          uploadedAt: summary.uploadedAt.toISOString(),
          deleteAt: summary.deleteAt.toISOString(),
        }
      : null,
    maxEntries: JOIN_LIST_MAX_ENTRIES,
    maxKeepDays: JOIN_LIST_MAX_KEEP_DAYS,
  });

  return {
    joinList: (groupId) => viewOf(groupId, service().summary(groupId)),

    replaceJoinList: async ({ groupId, entries, keepDays, actorId }) => {
      requireGroupAdmin(actorId, groupId, "导入入群名单");
      const summary = checked(() =>
        service().replace(groupId, entries, keepDays, actorId),
      );
      const until = formatDisplayTime(summary.deleteAt);
      audit({
        groupId,
        actorId,
        action: "admin_api:join_list_import",
        reason: `共 ${summary.total} 人，${until} 删除`,
      });
      const repeated = entries.length - summary.total;
      return {
        ...viewOf(groupId, summary),
        message: `已导入 ${summary.total} 人${
          repeated > 0 ? `（去掉 ${repeated} 行重复的）` : ""
        }，${until} 自动删除。`,
      };
    },

    keepJoinList: async ({ groupId, keepDays, actorId }) => {
      requireGroupAdmin(actorId, groupId, "修改名单的删除时间");
      const summary = checked(() => service().keepFor(groupId, keepDays));
      if (!summary) {
        throw notFound("这个群没有入群名单（还没导入，或已到期删除）。");
      }
      const until = formatDisplayTime(summary.deleteAt);
      audit({
        groupId,
        actorId,
        action: "admin_api:join_list_expiry",
        reason: `改为 ${until} 删除`,
      });
      return {
        ...viewOf(groupId, summary),
        message: `名单改为 ${until} 自动删除。`,
      };
    },

    removeJoinList: async ({ groupId, actorId }) => {
      requireGroupAdmin(actorId, groupId, "删除入群名单");
      const total = service().remove(groupId);
      if (total === 0) {
        throw notFound("这个群没有入群名单（还没导入，或已到期删除）。");
      }
      audit({
        groupId,
        actorId,
        action: "admin_api:join_list_remove",
        reason: `共 ${total} 人`,
      });
      return {
        ...viewOf(groupId, undefined),
        message: `已删除名单（${total} 人）。`,
      };
    },
  };
}

/** 名单内容或天数不合格时回 400。 */
function checked<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw badRequest(formatError(error));
  }
}
