import type { CardButton } from "../../bot/cardTemplate.js";
import {
  cardFromText,
  type CardResult,
  formatTime,
  viewButton,
} from "../../bot/commandKit.js";
import { PermissionLevel, PlatformLevel } from "../../kernel/enums.js";
import { expiryText } from "../../kernel/expiry.js";
import type { BlacklistEntry, BlacklistScope } from "./blacklistRepository.js";
import type { BlacklistContext } from "./context.js";

/** 黑名单的权限判定与列表卡（指令与回调共用）。 */

const PAGE_SIZE = 4;

const TITLE = "黑名单";

export const BLACKLIST_USAGE = [
  "用法：",
  "  /blacklist                            查看黑名单（群内=本群；私信=有权限的群，全局超管可查看全局）",
  "  /blacklist list 全局 [+页码]           查看全局黑名单",
  "  /blacklist add <QQ号|#短码> [30天] [原因]      加入本群黑名单（群内使用）；不填天数表示永久",
  "  /blacklist add 全局 <QQ号|#短码> [30天] [原因] 加入全局黑名单（仅全局超管）",
  "  /blacklist del <QQ号|#短码> [全局]      解除黑名单",
].join("\n");

/** 操作的是哪一份黑名单；`scope=global` 时 `groupId` 固定为空串。 */
export interface BlacklistTarget {
  scope: BlacklistScope;
  groupId: string;
}

export function blacklistTarget(
  isGlobal: boolean,
  groupId: string | undefined,
): BlacklistTarget {
  return isGlobal
    ? { scope: "global", groupId: "" }
    : { scope: "group", groupId: groupId ?? "" };
}

/** 权限不足时返回说明：本群要求审核员及以上，全局只允许全局超管。 */
export function blacklistDenial(
  ctx: BlacklistContext,
  target: BlacklistTarget,
  userId: string,
): string | undefined {
  if (target.scope === "global") {
    return ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)
      ? undefined
      : "权限不足：全局黑名单仅全局超管可操作。";
  }
  return target.groupId.length > 0 &&
    ctx.permissions.meetsInGroup(
      userId,
      target.groupId,
      PermissionLevel.Moderator,
    )
    ? undefined
    : "权限不足：本群黑名单需要审核员或以上权限。";
}

export function blacklistDisabledCard(): CardResult {
  return cardFromText(TITLE, "黑名单服务未启用。");
}

export function blacklistDeniedCard(reason: string): CardResult {
  return { ...cardFromText(TITLE, reason), ok: false };
}

/** 黑名单列表卡：每页 4 条，每条一个「解除N」按钮，切换作用域与翻页也是回调。 */
export function blacklistCard(
  ctx: BlacklistContext,
  target: BlacklistTarget,
  requestedPage: number,
  viewerId: string,
  notice?: string,
): CardResult {
  const blacklist = ctx.blacklist;
  if (!blacklist) {
    return blacklistDisabledCard();
  }
  const denied = blacklistDenial(ctx, target, viewerId);
  if (denied) {
    return blacklistDeniedCard(denied);
  }

  const isGlobal = target.scope === "global";
  const globalEntries = blacklist.globalEntries();
  const entries = isGlobal
    ? globalEntries
    : blacklist.entriesForGroup(target.groupId);
  const totalPages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, requestedPage), totalPages);
  const offset = (page - 1) * PAGE_SIZE;
  const slice = entries.slice(offset, offset + PAGE_SIZE);

  const lines = [
    ...ctx.helpers.renderNotice(notice),
    `**作用范围**：${
      isGlobal
        ? "全局（所有绑定群）"
        : `本群 ${ctx.helpers.groupLabel(target.groupId)}`
    }`,
    `**条目数**：共 ${entries.length} 条 · 第 ${page} / ${totalPages} 页`,
    "",
    ...(slice.length > 0
      ? slice.map((entry, index) => entryLine(ctx, entry, offset + index + 1))
      : ["（空）"]),
    "",
    isGlobal
      ? "全局黑名单会在所有绑定群拒绝其入群申请，并在其已在群内时移出群。"
      : "本群黑名单会拒绝其入群申请；已在群内则由「加入」动作移出群。",
  ];
  const rows: CardButton[][] = [
    [
      ...(isGlobal
        ? []
        : [
            pageButton("groupScope", `本群 ${entries.length}`, target, 1),
          ]),
      pageButton(
        "globalScope",
        `全局 ${globalEntries.length}`,
        blacklistTarget(true, undefined),
        1,
      ),
      pageButton("refresh", "刷新", target, page),
    ],
    slice.map((entry, index) => ({
      ...viewButton(
        `del-${index}`,
        `解除${index + 1}`,
        "blacklist",
        "del",
        target.scope,
        target.groupId,
        entry.userId,
        page,
      ),
      modal: {
        content: `确认解除第 ${offset + index + 1} 条黑名单？`,
        confirmText: "解除",
        cancelText: "取消",
      },
    })),
    [
      ...(page > 1 ? [pageButton("prev", "上一页", target, page - 1)] : []),
      ...(page < totalPages
        ? [pageButton("next", "下一页", target, page + 1)]
        : []),
    ],
  ];
  return cardFromText(TITLE, lines.join("\n"), {
    rows: rows.filter((row) => row.length > 0),
    footer: [BLACKLIST_USAGE],
  });
}

function entryLine(
  ctx: BlacklistContext,
  entry: BlacklistEntry,
  serial: number,
): string {
  const expiry = expiryText(entry.expiresAt);
  return (
    `${serial}. ${ctx.helpers.displayUser(entry.userId)}` +
    `（${entry.reason || "未填原因"}）` +
    ` — ${ctx.helpers.displayUser(entry.actorId)} @ ${formatTime(entry.createdAt)}` +
    (expiry ? ` · ${expiry}` : "")
  );
}

/** 切换作用域 / 翻页 / 刷新：都是「打开某份黑名单的第几页」。 */
function pageButton(
  id: string,
  label: string,
  target: BlacklistTarget,
  page: number,
): CardButton {
  return viewButton(
    id,
    label,
    "blacklist",
    "scope",
    target.scope,
    target.groupId,
    page,
  );
}
