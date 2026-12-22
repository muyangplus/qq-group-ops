/** `/audit`：审计记录查询卡。 */

import { extractPageToken } from "../../bot/callbackData.js";
import { type CardButton, renderCard } from "../../bot/cardTemplate.js";
import {
  cardFromText,
  type CardResult,
  clampLimit,
  type CommandResult,
  formatTime,
  viewButton,
} from "../../bot/commandKit.js";
import type { AuditContext } from "./context.js";
import { PermissionLevel } from "../../kernel/enums.js";

export function auditCard(
  ctx: AuditContext,
  targetGroupId: string,
  userId: string,
  page = 1,
  limit = 20,
): CardResult {
  if (!ctx.permissions.meetsInGroup(userId, targetGroupId, PermissionLevel.Moderator)) {
    const card = renderCard({
      title: "权限不足",
      lines: ["需要审核员或以上权限。"],
      rows: [[viewButton("help", "指令帮助", "help", "home")]],
    });
    return { ok: false, text: card.text, rich: card };
  }
  const groupLabel = ctx.helpers.displayGroup(targetGroupId);
  const size = limit > 0 ? limit : 20;
  // 最新的记录在前
  const all = ctx.auditLog.findByGroup(targetGroupId).slice().reverse();
  if (all.length === 0) {
    return cardFromText("审计记录", `群 ${groupLabel}：暂无审计记录。`, {
      rows: [
        [viewButton("refresh", "刷新", "audit", "page", targetGroupId, size, 1)],
      ],
      footer: [`本群：${groupLabel}`],
    });
  }
  const pageCount = Math.max(1, Math.ceil(all.length / size));
  const current = Math.min(Math.max(page, 1), pageCount);
  const slice = all.slice((current - 1) * size, current * size);
  const lines = [
    `**群**：${groupLabel}`,
    `**审计记录**：共 ${all.length} 条 · 第 ${current} / ${pageCount} 页（每页 ${size}）`,
  ];
  for (const record of slice) {
    const target = record.targetUserId
      ? ` → ${ctx.helpers.displayUser(record.targetUserId)}`
      : "";
    lines.push(
      `${formatTime(record.createdAt)} ${record.action} ${record.status}${
        record.actorId ? ` by ${ctx.helpers.displayUser(record.actorId)}` : ""
      }${target}`,
    );
  }
  const paging: CardButton[] = [];
  if (current > 1) {
    paging.push(
      viewButton("prev", "上一页", "audit", "page", targetGroupId, size, current - 1),
    );
  }
  if (current < pageCount) {
    paging.push(
      viewButton("next", "下一页", "audit", "page", targetGroupId, size, current + 1),
    );
  }
  paging.push(
    viewButton("refresh", "刷新", "audit", "page", targetGroupId, size, current),
  );
  const footer: string[] = [`本群：${groupLabel}`];
  return cardFromText("审计记录", lines.join("\n"), {
    rows: [paging],
    footer,
  });
}

export function handleAudit(
  ctx: AuditContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): CommandResult {
  const { page, rest } = extractPageToken(parts);
  const targetGroupId = ctx.helpers.resolveTargetGroupId(groupId, rest[0]);
  if (!targetGroupId) {
    const card = renderCard({
      title: "审计记录",
      lines: [
        "该指令需要在群内使用，或在私信中提供群号 / #群短码。",
        "用法：/audit [群号|#群短码] [每页数量] [+页码]",
      ],
      rows: [[viewButton("help", "指令帮助", "help", "home")]],
    });
    return { ok: false, text: card.text, rich: card };
  }
  const limit = clampLimit(groupId !== undefined ? rest[0] : rest[1]);
  return auditCard(ctx, targetGroupId, userId, page, limit);
}
