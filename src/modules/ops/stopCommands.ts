import { randomUUID } from "node:crypto";

import { AuditStatus } from "../../kernel/enums.js";
import { encodeCallback } from "../../bot/callbackData.js";
import type { CardButton } from "../../bot/cardTemplate.js";
import { describeStopUntil, parseStopDuration, type StopService, type StopState } from "./stop.js";
import type { OpsContext } from "./context.js";
import { deniedCard, helpButton, isSuperAdmin } from "./opsCards.js";
import {
  cardFromText,
  type CardResult,
  viewButton,
  viewButtonWithOptions,
} from "../../bot/commandKit.js";

/**
 * `/stop` 家族：**临时停机 / 静默**（ADR-0070，用户 2026-10-12 提出）。
 *
 * - `/stop`：让机器人**立即停机**（进程退出、不再自启；要恢复得手动启动或让进程管理器拉起）；
 * - `/stop 30m|2h|1d`：静默一段时间，到点自动恢复；
 * - `/stop forever`：永久静默，直到 `/start`；
 * - `/start`：手动恢复。
 *
 * 静默期间的边界（用户口径）：**非超管的消息完全不处理**（不回复、不审核、不推送），
 * 出站消息里**群聊一律不发**、私信只发给平台超管；定时发言 / 活动提醒 / 申诉轮转 / 入群对账
 * 这些会发消息的周期任务也一并停掉。`/stop` 与 `/start` 本身只对超管生效，所以静默中仍可用。
 *
 * 权限：全局超管，且**只走私信**（群里发会提示去私信 —— 停机是运维动作，不该在群里广播）。
 */

function denied(text: string): CardResult {
  return deniedCard("权限不足", text, "stop");
}

function helpRow(): CardButton[] {
  return [helpButton("stop")];
}

/** 前置检查：全局超管 + 装配了停机状态；不过时返回拒绝卡。 */
function requireStop(
  ctx: OpsContext,
  userId: string,
  deniedText = "停机 / 静默仅全局超管可操作。",
): { stop: StopService } | { card: CardResult } {
  if (!isSuperAdmin(ctx, userId)) {
    return { card: denied(deniedText) };
  }
  return ctx.stop
    ? { stop: ctx.stop }
    : { card: denied("停机不可用：当前进程不支持停机（测试环境）。") };
}

/** 平台级运维动作都写审计（不挂在任何群上）。 */
function writeAudit(
  ctx: OpsContext,
  userId: string,
  action: string,
  reason: string,
): void {
  ctx.auditLog.append({
    recordId: randomUUID(),
    groupId: "",
    actorId: userId,
    action,
    status: AuditStatus.Executed,
    reason,
    createdAt: new Date(),
  });
}

/** 停机前的二次确认弹窗（与「确认重启」同一套不可逆动作规范）。 */
export function confirmStopModal() {
  return {
    content:
      "确认停止机器人？停止后不会自动恢复，需手动恢复。",
    confirmText: "确认停止",
    cancelText: "取消",
  };
}

/** 静默回执卡（`/stop <时长>` 与 `/stop forever` 共用）。 */
function silencedCard(state: StopState): CardResult {
  const until = describeStopUntil(state);
  const forever = state.until === null;
  return cardFromText(
    "已进入静默",
    [
      `**静默到**：${until}`,
      forever
        ? "**无到期时间**，请使用 `/start` 恢复。"
        : "到期后自动恢复，无需手动操作。",
      "",
      "静默期间：**非超管的消息一律不处理**（不回复、不审核、不推送）；群内不发送任何消息，",
      "私信仅回复全局超管；定时发言、活动提醒、申诉轮转和入群对账同时暂停。",
      "全局超管仍可在私信中使用 `/start` 恢复，或使用 `/status proc` 查看状态。",
    ].join("\n"),
    { rows: [[viewButton("resume", "立即恢复", "stop", "resume"), ...helpRow()]] },
  );
}

/** 真正进入静默：改状态 + 写审计 + 回执（指令与卡片按钮共用）。 */
function startSilence(
  ctx: OpsContext,
  stop: StopService,
  userId: string,
  untilMs: number | null,
  reason: string,
  source: string,
): CardResult {
  const state = stop.silence({ untilMs, by: userId, reason });
  writeAudit(
    ctx,
    userId,
    "platform_silence",
    `静默到 ${describeStopUntil(state)}（${source}）`,
  );
  return silencedCard(state);
}

/**
 * `/stop`：打开**停机 / 静默选择卡**（不直接停机）。
 *
 * 权限：全局超管（群里发会先提示去私信）；没装配停机钩子时仍然可以**静默**
 * （静默不依赖进程管理器）。
 */
export function stopCard(
  ctx: OpsContext,
  userId: string,
): CardResult {
  const access = requireStop(ctx, userId);
  if ("card" in access) {
    return access.card;
  }
  const { stop } = access;
  const current = stop.current();
  const hook = ctx.stopProcess;
  const lines = [
    current
      ? `**当前状态**：静默中（到 ${describeStopUntil(current)}）`
      : "**当前状态**：正常运行",
    "",
    "**静默**（推荐用于突发故障）：机器人不发送消息，也不处理非全局超管的消息，但进程保持运行，",
    "到期后自动恢复，也可使用 `/start` 提前恢复。",
    "**停机**：进程直接退出。服务器有守护进程时会重新启动并保持静默，发送 `/start` 恢复；没有守护进程时需手动启动。",
    "",
    "请选择操作。「确认停止」会填入 `/stop now`，发送后才停机：",
  ];
  const rows = [
    [
      viewButton("s1h", "静默1小时", "stop", "silence", "1h"),
      viewButton("s1d", "静默1天", "stop", "silence", "1d"),
    ],
    [
      viewButton("sforever", "永久静默", "stop", "silence", "forever"),
      viewButton("resume", "立即恢复", "stop", "resume"),
    ],
  ];
  if (hook?.available) {
    rows.push([
      viewButtonWithOptions(
        "go",
        "确认停止",
        encodeCallback("stop", "go"),
        { modal: confirmStopModal() },
      ),
      ...helpRow(),
    ]);
  } else {
    lines.push(
      "（当前进程不支持停机，「确认停止」不可用；静默不受影响。）",
    );
    rows.push(helpRow());
  }
  return cardFromText("停机 / 静默", lines.join("\n"), { rows });
}

/** `/stop <时长>`：进入静默（`30m` / `2h` / `1d` / `forever`）。 */
export function stopSilenceCard(
  ctx: OpsContext,
  userId: string,
  raw: string,
): CardResult {
  const access = requireStop(ctx, userId);
  if ("card" in access) {
    return access.card;
  }
  const { stop } = access;
  const parsed = parseStopDuration(raw);
  if (!parsed.ok) {
    return {
      ...cardFromText(
        "无法识别时长",
        [
          parsed.error,
          "",
          "用法：`/stop 30m` · `/stop 2h` · `/stop 1d` · `/stop forever`",
        ].join("\n"),
        { rows: [helpRow()] },
      ),
      ok: false,
    };
  }
  return startSilence(ctx, stop, userId, parsed.ms, "/stop 指令", `/stop ${raw}`);
}

/** `/start`：手动恢复（清掉静默）。 */
export function stopResumeCard(
  ctx: OpsContext,
  userId: string,
): CardResult {
  const access = requireStop(ctx, userId, "恢复仅全局超管可操作。");
  if ("card" in access) {
    return access.card;
  }
  const { stop } = access;
  if (!stop.silenced()) {
    return cardFromText(
      "当前未处于静默状态",
      [
        "机器人正在正常运行（可能已到期自动恢复）。",
        "",
        "如需停机或静默，请发送 `/stop`。",
      ].join("\n"),
      { rows: [helpRow()] },
    );
  }
  const previous = stop.resume(userId);
  writeAudit(
    ctx,
    userId,
    "platform_resume",
    `恢复服务（原静默到 ${previous ? describeStopUntil(previous) : "未知"}）`,
  );
  return cardFromText(
    "已恢复",
    [
      "静默已解除：机器人已恢复处理群聊与私信。",
      "",
      previous?.until === null
        ? "（已手动解除**永久静默**。）"
        : "（如需再次静默，请发送 `/stop <时长>`。）",
    ].join("\n"),
    { rows: [helpRow()] },
  );
}

/** 回调：`cb:stop:go` —— 真正停机（回执先发出去，随后进程优雅退出、不自启）。 */
export function stopGoCard(
  ctx: OpsContext,
  userId: string,
): CardResult {
  if (!isSuperAdmin(ctx, userId)) {
    return denied("停机仅全局超管可操作。");
  }
  const hook = ctx.stopProcess;
  if (!hook?.available) {
    return denied("停机不可用：当前进程不支持停机（测试环境）。");
  }
  const accepted = hook.request({ requestedBy: userId, reason: "manual" });
  if (!accepted) {
    return {
      ...cardFromText(
        "停机失败",
        [
          "停机请求被拒绝，进程仍在运行（详见启动日志）。",
          "",
          "可先使用 `/stop <时长>` 静默。",
        ].join("\n"),
        { rows: [helpRow()] },
      ),
      ok: false,
    };
  }
  writeAudit(ctx, userId, "platform_stop", "手动停机（/stop）");
  return cardFromText(
    "正在停机",
    [
      "机器人正在保存数据并退出。",
      "",
      "服务器有守护进程时，机器人会重新启动并保持静默，届时会私信通知，发送 `/start` 恢复；",
      "没有守护进程时**不会自动启动**，需手动启动。",
      "如仅需暂停机器人发言，可使用 `/stop 30m` 等**静默**指令，到期后自动恢复。",
    ].join("\n"),
    { rows: [helpRow()] },
  );
}

/** 回调：`cb:stop:silence:<spec>` —— 卡片上的「静默 1 小时 / 1 天 / 永久」。 */
export function stopSilenceCallbackCard(
  ctx: OpsContext,
  userId: string,
  spec: string | undefined,
): CardResult {
  const access = requireStop(ctx, userId);
  if ("card" in access) {
    return access.card;
  }
  const { stop } = access;
  const parsed = parseStopDuration(spec ?? "");
  if (!parsed.ok) {
    return {
      ...cardFromText("静默失败", parsed.error, { rows: [helpRow()] }),
      ok: false,
    };
  }
  return startSilence(ctx, stop, userId, parsed.ms, "按卡片按钮静默", `卡片按钮 ${spec ?? ""}`);
}
