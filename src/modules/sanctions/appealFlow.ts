import type { CardResult } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { getLogger } from "../../kernel/logger.js";
import {
  buildAppealAcceptedCard,
  buildAppealRejectedCard,
  buildAppealReleaseFailedCard,
  buildReasonlessAppealGroupCard,
} from "./appealCards.js";
import type { AppealRecord } from "./appealRepository.js";
import type { AppealService } from "./appeals.js";
import type { SanctionsContext } from "./context.js";
import type { ModerationNotifier } from "./moderationNotifier.js";
import type { PunishmentRecord } from "./punishmentRepository.js";
import type { PunishmentService } from "./punishments.js";

/** 申诉流程：提交（带理由 / 无理由）与审核员处理。指令和按钮共用。 */

const log = getLogger("appeal-commands");

export interface AppealServices {
  appeals: AppealService;
  punishments: PunishmentService;
  notifier: ModerationNotifier;
}

/** 申诉需要三个服务都在；缺任何一个都按「未启用」处理。 */
export function appealServices(
  ctx: SanctionsContext,
): AppealServices | undefined {
  const { appeals, punishments, moderationNotifier: notifier } = ctx;
  return appeals && punishments && notifier
    ? { appeals, punishments, notifier }
    : undefined;
}

/** 带理由提交：先私信回执给当事人，再通知审核员。 */
export async function submitAppeal(
  { appeals, notifier }: AppealServices,
  punishment: PunishmentRecord,
  userId: string,
  reason: string,
): Promise<{ receipt: RichMessage; updated: boolean }> {
  const { appeal, updated } = await appeals.submit({
    punishment,
    userId,
    reason,
  });
  const receipt = notifier.appealReceipt(appeal, punishment, updated);
  await notifier.notifyAppellant(userId, receipt);
  if (!updated) {
    await notifier.notifyAppeal(appeal, punishment);
  }
  return { receipt, updated };
}

/**
 * 提交一条**无理由**申诉并通知审核员。
 *
 * `replyInGroup`：私信引导卡发不出去时为 `true`，只能在群里回一条**不含申诉内容**的提示；
 * 私信里点「直接提交」时为 `false`，直接回回执卡，还能点「补充理由」。
 */
export async function submitReasonlessAppeal(
  { appeals, notifier }: AppealServices,
  punishment: PunishmentRecord,
  userId: string,
  replyInGroup: boolean,
): Promise<CardResult> {
  const { appeal, updated } = await appeals.submit({
    punishment,
    userId,
    reason: "",
  });
  if (!updated) {
    await notifier.notifyAppeal(appeal, punishment);
  }
  log.info("reason-less appeal submitted", {
    punishmentId: punishment.recordId,
    appealId: appeal.appealId,
    updated,
    replyInGroup,
  });
  return okCard(
    replyInGroup
      ? buildReasonlessAppealGroupCard(userId)
      : notifier.appealReceipt(appeal, punishment, updated),
  );
}

/** 驳回申诉：处罚保持不变。 */
export async function rejectAppeal(
  services: AppealServices,
  appeal: AppealRecord,
  reviewerId: string,
): Promise<CardResult> {
  const { notifier } = services;
  await decide(services, appeal, false, reviewerId, "已驳回");
  return okCard(
    buildAppealRejectedCard(appeal, notifier.userLabelOf(reviewerId)),
  );
}

/** 通过申诉：先按处罚记录逐项撤销，再结案；处罚没解除成功时申诉保持待处理。 */
export async function acceptAppeal(
  services: AppealServices,
  appeal: AppealRecord,
  reviewerId: string,
): Promise<CardResult> {
  const released = await services.punishments.release({
    code: appeal.punishmentId,
    actorId: reviewerId,
    note: "通过申诉",
  });
  if (released && released.record.status !== "released") {
    return {
      ...okCard(buildAppealReleaseFailedCard(appeal, released.text)),
      ok: false,
    };
  }
  await decide(
    services,
    appeal,
    true,
    reviewerId,
    released?.text ?? "已通过申诉",
  );
  return okCard(buildAppealAcceptedCard(appeal, released?.text));
}

/** 结案，把结果告诉申诉人本人，再同步给收到过申诉的审核员，避免重复处理。 */
async function decide(
  { appeals, punishments, notifier }: AppealServices,
  appeal: AppealRecord,
  approved: boolean,
  reviewerId: string,
  note: string,
): Promise<void> {
  const punishment = punishments.get(appeal.punishmentId);
  await appeals.decide({
    code: appeal.appealId,
    reviewerId,
    status: approved ? "accepted" : "rejected",
    note,
  });
  if (!punishment) {
    return;
  }
  const sent = await notifier.notifyAppealDecision(
    appeal,
    punishment,
    approved,
    reviewerId,
    note,
  );
  if (!sent.ok) {
    log.warn("appeal decision notify failed", {
      appealId: appeal.appealId,
      userId: appeal.userId,
      error: sent.detail,
    });
  }
  await notifier.notifyAppealHandled(appeal, punishment, approved, reviewerId);
}

function okCard(card: RichMessage): CardResult {
  return { ok: true, text: card.text, rich: card };
}
