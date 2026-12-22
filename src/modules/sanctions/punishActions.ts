import { PlatformLevel } from "../../kernel/enums.js";
import type { BlacklistScope } from "../blacklist/blacklistRepository.js";
import type { SanctionsContext } from "./context.js";
import type { PunishmentRecord } from "./punishmentRepository.js";
import type { PunishmentActionResult, PunishmentService } from "./punishments.js";

/** 对一条处罚的调整；指令与按钮都先翻译成它，再走 `adjustPunishment`。 */
export type PunishmentAdjustment =
  | { kind: "release"; note?: string }
  | { kind: "mute"; seconds: number }
  | { kind: "kick" }
  | { kind: "blacklist"; scope: BlacklistScope; reason?: string };

export interface AdjustmentOutcome extends PunishmentActionResult {
  /** 回执卡标题。 */
  title: string;
}

/** 全局拉黑影响所有绑定群，在「审核员及以上」之外还要求全局超管。 */
export function adjustmentDenial(
  ctx: SanctionsContext,
  adjustment: PunishmentAdjustment,
  userId: string,
): string | undefined {
  return adjustment.kind === "blacklist" &&
    adjustment.scope === "global" &&
    !ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)
    ? "权限不足：全局拉黑仅超级管理员可操作。"
    : undefined;
}

/** 执行调整；成功后把该处罚下的待处理申诉一并标记为已处理。调用方负责鉴权。 */
export async function adjustPunishment(
  ctx: SanctionsContext,
  punishments: PunishmentService,
  record: PunishmentRecord,
  actorId: string,
  adjustment: PunishmentAdjustment,
): Promise<AdjustmentOutcome | undefined> {
  const result = await execute(
    punishments,
    { code: record.recordId, actorId },
    adjustment,
  );
  if (!result) {
    return undefined;
  }
  const { title, failedTitle, appealNote } = describe(adjustment);
  if (result.ok) {
    await ctx.appeals?.acceptByPunishment({
      punishmentId: record.recordId,
      reviewerId: actorId,
      note: appealNote,
    });
  }
  return { ...result, title: result.ok ? title : failedTitle };
}

function execute(
  punishments: PunishmentService,
  target: { code: string; actorId: string },
  adjustment: PunishmentAdjustment,
): Promise<PunishmentActionResult | undefined> {
  switch (adjustment.kind) {
    case "release":
      return punishments.release({ ...target, note: adjustment.note });
    case "mute":
      return punishments.setMute({ ...target, seconds: adjustment.seconds });
    case "kick":
      return punishments.kick(target);
    case "blacklist":
      return punishments.blacklistUser({
        ...target,
        scope: adjustment.scope,
        reason: adjustment.reason,
      });
  }
}

function describe(adjustment: PunishmentAdjustment): {
  title: string;
  failedTitle: string;
  appealNote: string;
} {
  switch (adjustment.kind) {
    case "release":
      return {
        title: "已解除处罚",
        failedTitle: "解除失败",
        appealNote: "已解除处罚",
      };
    case "mute":
      return {
        title: "已调整禁言时长",
        failedTitle: "禁言时长没有改成",
        appealNote: "已调整禁言时长",
      };
    case "kick":
      return {
        title: "已移出群",
        failedTitle: "没有移出群",
        appealNote: "已移出群",
      };
    case "blacklist":
      return {
        title: adjustment.scope === "global" ? "已全局拉黑" : "已拉黑本群",
        failedTitle: "拉黑失败",
        appealNote: "已拉黑",
      };
  }
}
