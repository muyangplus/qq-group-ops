import { runInBackground } from "../../kernel/backgroundTasks.js";
import { expiryAfterDays } from "../../kernel/expiry.js";
import { getLogger } from "../../kernel/logger.js";
import type { AppealRecord } from "../../modules/sanctions/appealRepository.js";
import type { AppealService } from "../../modules/sanctions/appeals.js";
import type { PunishmentRecord } from "../../modules/sanctions/punishmentRepository.js";
import type { PunishmentService } from "../../modules/sanctions/punishments.js";
import type {
  AdminApiAppealItem,
  AdminApiPunishmentItem,
  AdminApiSanctionsFilter,
  AdminApiSanctionsReaders,
  AdminApiSanctionsWriters,
} from "../contract/index.js";
import { conflict, notFound } from "../errors.js";
import { requireService, sliceOf, truncate, type AdminApiBackendContext } from "./context.js";

const log = getLogger("admin-api");

type PunishInput = Parameters<AdminApiSanctionsWriters["punish"]>[0];

export function createSanctionsBackend(
  ctx: AdminApiBackendContext,
): AdminApiSanctionsReaders & AdminApiSanctionsWriters {
  const {
    deps,
    entities,
    now,
    audit,
    requireGroupModerator,
    requireGlobalSuperAdmin,
  } = ctx;

  /** 处罚记录 → API 形状（动作摘要的用词与指令层卡片一致）。 */
  const punishmentItem = (
    record: PunishmentRecord,
  ): AdminApiPunishmentItem => ({
    recordId: record.recordId,
    code: codeOf(record.recordId),
    groupId: record.groupId,
    group: entities.group(record.groupId),
    userId: record.userId,
    target: entities.user(record.userId),
    actorId: record.actorId,
    actor: entities.user(record.actorId),
    source: record.source,
    ruleReason: record.ruleReason,
    messageExcerpt: record.messageExcerpt,
    actions: punishmentActionsLabel(record.actions),
    detail: record.detail,
    status: record.status,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  });

  /** 申诉记录 → API 形状；`holdMinutes` 用来算「还剩多少分钟超时转派」。 */
  const appealItem = (
    record: AppealRecord,
    holdMinutes: number,
  ): AdminApiAppealItem => {
    const pending = record.status === "pending";
    const elapsedMinutes = Math.floor(
      (now().getTime() - record.createdAt.getTime()) / 60_000,
    );
    const remaining = holdMinutes - elapsedMinutes;
    const punishment = deps.punishments?.get(record.punishmentId);
    return {
      appealId: record.appealId,
      code: codeOf(record.appealId),
      punishmentId: record.punishmentId,
      punishmentCode: codeOf(record.punishmentId),
      ...(punishment !== undefined
        ? {
            punishment: {
              actions: punishmentActionsLabel(punishment.actions),
              ruleReason: punishment.ruleReason,
              messageExcerpt: punishment.messageExcerpt,
              status: punishment.status,
              createdAt: punishment.createdAt.toISOString(),
            },
          }
        : {}),
      groupId: record.groupId,
      group: entities.group(record.groupId),
      userId: record.userId,
      appellant: entities.user(record.userId),
      reason: record.reason,
      status: record.status,
      reviewerId: record.reviewerId,
      ...(record.reviewerId.length > 0
        ? { reviewer: entities.user(record.reviewerId) }
        : {}),
      note: record.note,
      createdAt: record.createdAt.toISOString(),
      ...(record.reviewedAt !== undefined
        ? { reviewedAt: record.reviewedAt.toISOString() }
        : {}),
      ...(pending ? { holdRemainingMinutes: remaining } : {}),
      overdue: pending && holdMinutes > 0 && remaining < 0,
    };
  };

  const requirePunishments = (): PunishmentService =>
    requireService(
      deps.punishments,
      "处罚数据源未装配（只读巡检模式 / 缺少数据库）。",
    );

  const requireAppeals = (): AppealService =>
    requireService(
      deps.appeals,
      "申诉数据源未装配（只读巡检模式 / 缺少数据库）。",
    );

  /** 申诉超时转派的时限（热配置；没装配时为 0 = 不转派）。 */
  const holdMinutesOf = (): number =>
    deps.platform?.get("appealHoldMinutes") ?? 0;

  /** 通过申诉 = 撤销处罚（与指令层一致：逐项撤销，撤回与踢出不可逆）。
   * 处罚没解除成功时抛 409，申诉保持待处理；否则返回人话摘要。 */
  const releaseForAppeal = async (
    punishmentId: string,
    actorId: string,
  ): Promise<string> => {
    const released = await deps.punishments?.release({
      code: punishmentId,
      actorId,
      note: "通过申诉",
    });
    if (released && released.record.status !== "released") {
      throw conflict(`申诉未处理：${released.text}`);
    }
    return (
      released?.text ?? "已通过申诉（处罚记录已不存在，只更新申诉状态）"
    );
  };

  /** 私信申诉人与其他审核员（与指令层同一条通道；失败只记日志，不影响结论）。 */
  const notifyAppealOutcome = async (outcome: {
    appeal: AppealRecord;
    punishment: PunishmentRecord;
    accepted: boolean;
    actorId: string;
    message: string;
  }): Promise<void> => {
    const notifier = deps.moderationNotifier;
    if (!notifier) {
      return;
    }
    const { appeal, punishment, accepted, actorId, message } = outcome;
    const sent = await notifier.notifyAppealDecision(
      appeal,
      punishment,
      accepted,
      actorId,
      message,
    );
    if (!sent.ok) {
      log.warn("appeal decision notify failed", {
        appealId: appeal.appealId,
        detail: sent.detail,
      });
    }
    await notifier.notifyAppealHandled(appeal, punishment, accepted, actorId);
  };

  /** 符合条件的处罚记录（新 → 旧）。 */
  const selectPunishments = (options: AdminApiSanctionsFilter): PunishmentRecord[] => {
    const service = requirePunishments();
    const records =
      options.group === undefined
        ? service.listAll()
        : service.listByGroup(options.group, Number.MAX_SAFE_INTEGER);
    return records.filter(
      (record) =>
        (options.status === undefined || record.status === options.status) &&
        (options.userId === undefined || record.userId === options.userId),
    );
  };

  return {
    punishments: async (options) =>
      selectPunishments(options).map(punishmentItem),

    punishmentPage: async (options, range) =>
      sliceOf(selectPunishments(options), range, punishmentItem),

    appeals: async (options) => {
      const service = requireAppeals();
      const holdMinutes = holdMinutesOf();
      const all = service
        .listAll()
        .filter(
          (record) =>
            (options.group === undefined || record.groupId === options.group) &&
            (options.userId === undefined || record.userId === options.userId),
        );
      const filtered =
        options.status === undefined
          ? all
          : all.filter((record) => record.status === options.status);
      return {
        items: filtered.map((record) => appealItem(record, holdMinutes)),
        holdMinutes,
        pendingCount: all.filter((record) => record.status === "pending").length,
      };
    },

    punish: async (input) => {
      const service = requirePunishments();
      const record = service.get(input.code);
      if (!record) {
        throw notFound(`未找到处罚记录：${input.code}`);
      }
      requireGroupModerator(input.actorId, record.groupId, "处罚管理");
      if (input.action === "blacklist" && input.scope === "global") {
        requireGlobalSuperAdmin(input.actorId, "全局拉黑");
      }

      const { actorId } = input;
      const code = record.recordId;
      const result = await applyPunishment(service, code, input);
      if (!result) {
        throw notFound(`未找到处罚记录：${input.code}`);
      }

      // 处置即回应申诉：与指令层 `/punish …` 一致，成功后顺手把该处罚下待处理的申诉判定为已通过
      let acceptedAppeals = 0;
      if (result.ok) {
        const decided = await deps.appeals?.acceptByPunishment({
          punishmentId: code,
          reviewerId: actorId,
          note: PUNISH_ACTION_NOTES[input.action],
        });
        acceptedAppeals = decided?.length ?? 0;
      }
      audit({
        groupId: record.groupId,
        actorId,
        action: `admin_api:punish_${input.action}`,
        ok: result.ok,
        reason: `处罚 ${codeOf(code)}${punishmentDetail(input)}：${truncate(result.text, 120)}`,
        targetUserId: record.userId,
      });
      log.info("admin api punished record", {
        recordId: code,
        action: input.action,
        actorId,
        ok: result.ok,
        acceptedAppeals,
      });
      return {
        ok: result.ok,
        message: result.text,
        punishment: punishmentItem(result.record),
        acceptedAppeals,
      };
    },

    decideAppeal: async (input) => {
      const service = requireAppeals();
      const appeal = service.get(input.code);
      if (!appeal) {
        throw notFound(`未找到申诉记录：${input.code}`);
      }
      requireGroupModerator(input.actorId, appeal.groupId, "处理申诉");
      if (appeal.status !== "pending") {
        throw conflict(
          `该申诉已经处理过了（${appeal.status === "accepted" ? "已通过" : "已驳回"}）。`,
        );
      }
      const { actorId } = input;
      const accepted = input.decision === "accepted";
      const punishment = deps.punishments?.get(appeal.punishmentId);
      const outcome = await service.whileReviewing(appeal.appealId, async () => {
        const note = accepted
          ? await releaseForAppeal(appeal.punishmentId, actorId)
          : input.note?.trim() || "已驳回";
        const decided = await service.decide({
          code: appeal.appealId,
          reviewerId: actorId,
          status: input.decision,
          note,
        });
        if (!decided) {
          throw notFound(`未找到申诉记录：${input.code}`);
        }
        return { updated: decided, message: note };
      });
      if (!outcome) {
        throw conflict("其他审核员正在处理这条申诉，稍后再看结果。");
      }
      const { updated, message } = outcome;
      if (punishment) {
        // 逐个私信要等 QQ 接口（线上约 2 秒），结论已经落定，不让页面跟着等
        runInBackground(`appeal-notify:${appeal.appealId}`, () =>
          notifyAppealOutcome({
            appeal: updated,
            punishment,
            accepted,
            actorId,
            message,
          }),
        );
      }
      audit({
        groupId: appeal.groupId,
        actorId,
        action: `admin_api:appeal_${accepted ? "accept" : "reject"}`,
        reason: `申诉 #${appeal.appealId}：${truncate(message, 120)}`,
        targetUserId: appeal.userId,
      });
      log.info("admin api decided appeal", {
        appealId: appeal.appealId,
        decision: input.decision,
        actorId,
      });
      return {
        appeal: appealItem(updated, holdMinutesOf()),
        decision: input.decision,
        message,
      };
    },
  };
}

/** 执行一个处罚动作（与指令层 `/punish …` 同一个领域服务）。 */
function applyPunishment(
  service: PunishmentService,
  code: string,
  input: PunishInput,
): ReturnType<PunishmentService["release"]> {
  const { action, actorId, note, reason } = input;
  switch (action) {
    case "release":
      return service.release({ code, actorId, ...(note ? { note } : {}) });
    case "mute":
      return service.setMute({ code, actorId, seconds: input.seconds ?? 0 });
    case "kick":
      return service.kick({ code, actorId });
    case "blacklist":
      return service.blacklistUser({
        code,
        actorId,
        scope: input.scope ?? "group",
        ...(reason ? { reason } : {}),
        expiresAt: expiryAfterDays(input.days),
      });
  }
}

/** 审计里附带的动作参数（带前导空格；没有参数时为空串）。 */
function punishmentDetail(input: PunishInput): string {
  switch (input.action) {
    case "mute":
      return ` 禁言=${input.seconds ?? 0} 秒`;
    case "blacklist":
      return ` 范围=${input.scope ?? "group"} 期限=${input.days === undefined ? "永久" : `${input.days} 天`}`;
    default:
      return "";
  }
}

/**
 * 处罚 / 申诉的短码就是它们自己的 `recordId`（6 位随机码，展示成 `#A1B2C3`），
 * 不需要经短码表。
 */
function codeOf(recordId: string): string {
  return `#${recordId}`;
}

/** 处罚动作成功后写进申诉备注的话术（与指令层逐条一致）。 */
const PUNISH_ACTION_NOTES: Record<PunishInput["action"], string> = {
  release: "已解除处罚",
  mute: "已调整禁言时长",
  kick: "已移出群",
  blacklist: "已拉黑",
};

/**
 * 处罚动作摘要（用词与指令层卡片一致：`messageGuard.ts` 的 `punishLabel`）。
 *
 * 顺序固定「撤回 → 禁言 → 移出群 → 拉黑」，空则「仅警告」——后台表格里一眼能比。
 */
function punishmentActionsLabel(
  actions: PunishmentRecord["actions"],
): string {
  const parts: string[] = [];
  if (actions.recalled) {
    parts.push("撤回消息");
  }
  if (actions.muted) {
    parts.push(`禁言 ${actions.muteDurationSeconds} 秒`);
  }
  if (actions.kicked) {
    parts.push("移出群");
  }
  if (actions.blacklist === "global") {
    parts.push("拉黑（全局）");
  } else if (actions.blacklist === "group") {
    parts.push("拉黑（本群）");
  }
  return parts.length > 0 ? parts.join(" + ") : "仅警告";
}
