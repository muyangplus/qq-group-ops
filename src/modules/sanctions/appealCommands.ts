import {
  cardFromText,
  type CardResult,
  type CommandResult,
  formatTime,
  normalize,
  viewButton,
} from "../../bot/commandKit.js";
import { PermissionLevel } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import { buildDuplicateAppealCard } from "./appealCards.js";
import {
  acceptAppeal,
  type AppealServices,
  appealServices,
  rejectAppeal,
  submitAppeal,
  submitReasonlessAppeal,
} from "./appealFlow.js";
import type { AppealRecord, AppealStatus } from "./appealRepository.js";
import type { AppealService } from "./appeals.js";
import type { SanctionsContext } from "./context.js";
import type { PunishmentRecord } from "./punishmentRepository.js";

/**
 * `/appeal` 指令与 `cb:appeal:*` 按钮（§B8）。
 *
 * - 当事人用 `/appeal #处罚短码 [理由]` 提交申诉（也可点群内警告卡上的「我要申诉」按钮）；
 * - 机器人把申诉私信推送给审核员，审核员在卡片上直接调整处罚（`cb:punish:*`）或通过 / 驳回。
 *
 * 群内提交是**静默**的：结果只走私信，不在群里回「已申诉」。
 */
export const APPEAL_USAGE = [
  "用法：",
  "  /appeal <#处罚短码> [理由]   对某条处罚提交申诉（只能申诉自己的处罚）",
  "  /appeal list                 查看我提交过的申诉",
].join("\n");

const log = getLogger("appeal-commands");

/** 「我的申诉」最多列出的条数。 */
const LIST_LIMIT = 10;

const STATUS_LABELS: Record<AppealStatus, string> = {
  pending: "待处理",
  accepted: "已通过",
  rejected: "已驳回",
};

export async function handleAppeal(
  ctx: SanctionsContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  const services = appealServices(ctx);
  if (!services) {
    return { ok: false, text: "申诉服务未启用。" };
  }
  const action = normalize(parts[1]);
  if (!action) {
    return { ok: false, text: APPEAL_USAGE };
  }
  if (action === "list" || action === "列表") {
    return appealListCard(services.appeals, userId, groupId);
  }

  const record = services.punishments.get(parts[1]);
  if (!record) {
    return {
      ok: false,
      text: `未找到处罚记录：${parts[1]}\n\n${APPEAL_USAGE}`,
    };
  }
  if (record.userId !== userId) {
    return { ok: false, text: "只能对自己的处罚提交申诉。" };
  }
  // 群内静默：申诉是隐私动作，只走私信
  const silent = groupId !== undefined ? { silent: true } : {};
  const pending = services.appeals.pendingFor(record.recordId, userId);
  if (pending) {
    const card = buildDuplicateAppealCard(pending);
    const sent = await services.notifier.notifyAppellant(userId, card);
    return {
      ok: false,
      text: sent.ok ? "结果已私信发送。" : card.text,
      rich: card,
      ...silent,
    };
  }
  const { receipt, updated } = await submitAppeal(
    services,
    record,
    userId,
    parts.slice(2).join(" "),
  );
  return {
    ok: true,
    text: updated
      ? "申诉理由已更新，已私信给你回执。"
      : "申诉已提交，已私信给你回执。",
    rich: receipt,
    ...silent,
  };
}

/** 我的申诉列表卡；群内只列本群的。 */
function appealListCard(
  appeals: AppealService,
  userId: string,
  groupId: string | undefined,
): CardResult {
  const records = appeals
    .listForUser(userId, Number.MAX_SAFE_INTEGER)
    .filter((appeal) => groupId === undefined || appeal.groupId === groupId);
  const lines = [
    `**申诉数**：${records.length}`,
    "",
    ...(records.length > 0
      ? records.slice(0, LIST_LIMIT).flatMap(appealLines)
      : ["（暂无申诉）"]),
  ];
  return cardFromText("我的申诉", lines.join("\n"), {
    rows: [[viewButton("help", "申诉帮助", "help", "topic", "appeal")]],
    footer: [APPEAL_USAGE],
  });
}

function appealLines(appeal: AppealRecord, index: number): string[] {
  return [
    `${index + 1}. #${appeal.appealId}（处罚 #${appeal.punishmentId}）` +
      ` — ${STATUS_LABELS[appeal.status]}` +
      ` @ ${formatTime(appeal.createdAt)}`,
    ...(appeal.note ? [`  处理备注：${appeal.note}`] : []),
  ];
}

/**
 * `cb:appeal:*` 回调入口。返回 `undefined` 表示不产生任何消息。
 *
 * - `new`：群内处罚卡的「我要申诉」按钮；
 * - `submit`：私信引导卡上的「直接提交」；
 * - `accept` / `reject`：审核员在申诉卡片上处理。
 */
export async function appealCallbackCard(
  ctx: SanctionsContext,
  action: string,
  args: readonly string[],
  userId: string,
): Promise<CardResult | undefined> {
  const services = appealServices(ctx);
  if (!services) {
    return undefined;
  }
  switch (action) {
    case "new":
    case "submit": {
      const record = services.punishments.get(args[0]);
      // 只有当事人能申诉；无权时不发任何消息，避免在群里暴露申诉行为
      if (!record || record.userId !== userId) {
        return undefined;
      }
      return action === "new"
        ? startAppeal(services, record, userId)
        : submitFromGuide(services, record, userId);
    }
    case "accept":
    case "reject":
      return reviewAppeal(ctx, services, action, args[0], userId);
    default:
      return undefined;
  }
}

/** 「我要申诉」：把引导卡私信给当事人，群里不发消息。 */
async function startAppeal(
  services: AppealServices,
  record: PunishmentRecord,
  userId: string,
): Promise<CardResult | undefined> {
  const { appeals, notifier } = services;
  const pending = appeals.pendingFor(record.recordId, userId);
  if (pending) {
    await notifier.notifyAppellant(userId, buildDuplicateAppealCard(pending));
    return undefined;
  }
  const sent = await notifier.notifyAppellant(
    userId,
    notifier.appealGuide(record),
  );
  if (sent.ok) {
    log.info("appeal guide sent", { punishmentId: record.recordId, userId });
    return undefined;
  }
  // 私信不可用（沙箱限制 / 没私聊过机器人 / 主动消息被关）时不能丢掉申诉：直接按无理由提交
  log.warn("appeal guide failed, submitting reason-less appeal", {
    punishmentId: record.recordId,
    userId,
    error: sent.detail,
  });
  return submitReasonlessAppeal(services, record, userId, true);
}

/** 「直接提交」：回调不经过客户端发送，被禁言也能用。 */
async function submitFromGuide(
  services: AppealServices,
  record: PunishmentRecord,
  userId: string,
): Promise<CardResult> {
  const pending = services.appeals.pendingFor(record.recordId, userId);
  if (pending) {
    const card = buildDuplicateAppealCard(pending);
    return { ok: false, text: card.text, rich: card };
  }
  return submitReasonlessAppeal(services, record, userId, false);
}

async function reviewAppeal(
  ctx: SanctionsContext,
  services: AppealServices,
  action: "accept" | "reject",
  code: string | undefined,
  reviewerId: string,
): Promise<CardResult> {
  const appeal = services.appeals.get(code);
  if (!appeal) {
    return cardFromText("申诉处理", "未找到该申诉记录。");
  }
  if (
    !ctx.permissions.meetsInGroup(
      reviewerId,
      appeal.groupId,
      PermissionLevel.Moderator,
    )
  ) {
    return cardFromText(
      "申诉处理",
      "权限不足：处理申诉需要审核员或以上权限。",
    );
  }
  if (appeal.status !== "pending") {
    return cardFromText(
      "申诉处理",
      `该申诉已经处理过了（${STATUS_LABELS[appeal.status]}）。`,
    );
  }
  const result = await services.appeals.whileReviewing(appeal.appealId, () =>
    action === "accept"
      ? acceptAppeal(services, appeal, reviewerId)
      : rejectAppeal(services, appeal, reviewerId),
  );
  return result ?? cardFromText("申诉处理", "其他审核员正在处理这条申诉，稍后再看结果。");
}
