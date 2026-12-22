import { type CardButton, renderCard } from "../../bot/cardTemplate.js";
import {
  cardFromText,
  type CardResult,
  formatTime,
  viewButton,
} from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { PermissionLevel } from "../../kernel/enums.js";
import { describePunishmentActions, excerptLines, ruleLine } from "./cardParts.js";
import type { SanctionsContext } from "./context.js";
import {
  buildModerationReceipt,
  buildMuteOptionsCard,
} from "./punishmentCards.js";
import type { PunishmentRecord } from "./punishmentRepository.js";
import type { PunishmentService } from "./punishments.js";

/** `/punish` 的权限判定与卡片：列表、详情、禁言时长、处理回执。 */

const PAGE_SIZE = 4;

export const PUNISH_USAGE = [
  "用法（需要该群审核员及以上权限）：",
  "  /punish <#处罚短码>                 查看处罚详情与可执行动作",
  "  /punish list [+页码]                本群最近处罚记录",
  "  /punish release <#处罚短码> [说明]   解除处罚（解除禁言 / 解除拉黑）",
  "  /punish mute <#处罚短码> <秒>        修改禁言时长（0 = 解除禁言）",
  "  /punish kick <#处罚短码>             移出群",
  "  /punish blacklist <#处罚短码> [全局] [原因]  拉黑（默认本群）",
].join("\n");

/** 审核员及以上才能查看 / 调整该群的处罚；权限不足时返回说明。 */
export function punishDenial(
  ctx: SanctionsContext,
  groupId: string,
  userId: string,
): string | undefined {
  return ctx.permissions.meetsInGroup(
    userId,
    groupId,
    PermissionLevel.Moderator,
  )
    ? undefined
    : "权限不足：处罚管理需要审核员或以上权限。";
}

/** 处罚详情卡（复用处罚通知卡：正文 + 全部调整按钮）。`inGroup` = 会发到群里，不带规则与原文。 */
export function punishDetailCard(
  ctx: SanctionsContext,
  record: PunishmentRecord,
  viewerId: string,
  inGroup: boolean,
): CardResult {
  const denied = punishDenial(ctx, record.groupId, viewerId);
  if (denied) {
    return { ...cardFromText("处罚详情", denied), ok: false };
  }
  return okCard(
    ctx.moderationNotifier?.punishmentCard(record, viewerId, inGroup) ??
      renderCard({
        title: "处罚详情",
        lines: detailLines(ctx, record, inGroup),
        rows: [
          [
            viewButton(
              "release",
              "解除处罚",
              "punish",
              "release",
              record.recordId,
            ),
          ],
        ],
        footer: [PUNISH_USAGE],
      }),
  );
}

/** 本群处罚记录列表卡（每页 4 条，点「查看N」进详情）。调用方负责鉴权。 */
export function punishListCard(
  ctx: SanctionsContext,
  punishments: PunishmentService,
  groupId: string,
  page: number,
): CardResult {
  const records = punishments.listByGroup(groupId, Number.MAX_SAFE_INTEGER);
  const totalPages = Math.max(1, Math.ceil(records.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), totalPages);
  const offset = (current - 1) * PAGE_SIZE;
  const slice = records.slice(offset, offset + PAGE_SIZE);
  const lines = [
    `**群**：${ctx.helpers.groupLabel(groupId)}`,
    `**记录数**：共 ${records.length} 条 · 第 ${current} / ${totalPages} 页`,
    "",
    ...(slice.length > 0
      ? slice.map(
          (record, index) =>
            `${offset + index + 1}. #${record.recordId}` +
            ` ${ctx.helpers.displayUser(record.userId)}` +
            ` — ${statusLabel(record)}` +
            ` @ ${formatTime(record.createdAt)}`,
        )
      : ["（暂无处罚记录）"]),
  ];
  const pageButton = (id: string, label: string, target: number): CardButton =>
    viewButton(id, label, "punish", "list", groupId, target);
  const rows: CardButton[][] = [
    slice.map((record, index) =>
      viewButton(
        `view-${index}`,
        `查看${index + 1}`,
        "punish",
        "view",
        record.recordId,
      ),
    ),
    [
      ...(current > 1 ? [pageButton("prev", "上一页", current - 1)] : []),
      ...(current < totalPages
        ? [pageButton("next", "下一页", current + 1)]
        : []),
    ],
  ];
  return cardFromText("处罚记录", lines.join("\n"), {
    rows: rows.filter((row) => row.length > 0),
    footer: ["「查看N」仅对本群审核员及以上可见。", PUNISH_USAGE],
  });
}

/** 「禁言时长」按钮的预设时长子卡。 */
export function muteOptionsCard(
  ctx: SanctionsContext,
  record: PunishmentRecord,
): CardResult {
  const notifier = ctx.moderationNotifier;
  return okCard(
    buildMuteOptionsCard({
      recordId: record.recordId,
      userLabel: notifier?.userLabelOf(record.userId) ?? record.userId,
      groupLabel: notifier?.groupLabelOf(record.groupId) ?? record.groupId,
      currentSeconds: record.actions.muteDurationSeconds,
      withButtons: notifier?.keyboardAvailable ?? true,
    }),
  );
}

/** 调整处罚后的回执卡：结果 + 最新的处罚详情。`inGroup` 同 {@link punishDetailCard}。 */
export function receiptCard(
  ctx: SanctionsContext,
  record: PunishmentRecord,
  title: string,
  text: string,
  inGroup: boolean,
): CardResult {
  return okCard(
    buildModerationReceipt({
      title,
      lines: [text, ...detailLines(ctx, record, inGroup)],
      recordId: record.recordId,
      withButtons: ctx.moderationNotifier?.keyboardAvailable ?? true,
    }),
  );
}

function detailLines(
  ctx: SanctionsContext,
  record: PunishmentRecord,
  inGroup: boolean,
): string[] {
  const notifier = ctx.moderationNotifier;
  return [
    ...(inGroup ? [] : excerptLines(record.messageExcerpt)),
    `**记录**：#${record.recordId}`,
    `**群**：${notifier?.groupLabelOf(record.groupId) ?? ctx.helpers.groupLabel(record.groupId)}`,
    `**当事人**：${notifier?.userLabelOf(record.userId) ?? ctx.helpers.displayUser(record.userId)}`,
    ruleLine(record, inGroup),
    `**动作**：${describePunishmentActions(record.actions)}`,
    `**状态**：${statusLabel(record)}`,
    ...(record.detail ? [`**执行结果**：${record.detail}`] : []),
    `**时间**：${formatTime(record.createdAt)}`,
  ];
}

function statusLabel(record: PunishmentRecord): string {
  return record.status === "released" ? "已解除" : "生效中";
}

function okCard(card: RichMessage): CardResult {
  return { ok: true, text: card.text, rich: card };
}
