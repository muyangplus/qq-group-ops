import {
  actionButton,
  cardFromText,
  viewButton,
  type CardResult,
  type CommandResult,
} from "../../bot/commandKit.js";
import { resolveGroupScope } from "../../bot/groupScope.js";
import { encodeCallback } from "../../bot/callbackData.js";
import { renderCard, type CardButton } from "../../bot/cardTemplate.js";
import { PermissionLevel } from "../../kernel/enums.js";
import type { OpsContext } from "./context.js";
import { deniedCard, helpButton, isSuperAdmin, procButton } from "./opsCards.js";
import { processDetailLines, processSummaryLine } from "./processDetails.js";

/**
 * `/status` 状态总览卡（群 / 用户 / 待审批 / 全量消息模式 + 刷新与入口按钮），
 * 底部追加一行**进程精简信息**；`/status proc` 出进程全套详情（仅全局超管）。
 */

/** 布尔状态的中文写法（用户口径：卡片正文里不要出现 true / false）。 */
function onOff(value: boolean): string {
  return value ? "开启" : "关闭";
}

/** 禁言时长的人话写法：600 秒 → 「10 分钟」。 */
function formatDurationLabel(seconds: number): string {
  if (seconds <= 0) {
    return "未设置";
  }
  if (seconds < 60) {
    return `${seconds} 秒`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const rest = seconds % 60;
    return rest === 0 ? `${minutes} 分钟` : `${minutes} 分 ${rest} 秒`;
  }
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  return restMinutes === 0
    ? `${hours} 小时`
    : `${hours} 小时 ${restMinutes} 分`;
}

/** 「全量消息模式」的中文解释（用户最常需要确认的一项）。 */
function messageModeLabel(mode: string | undefined): string {
  if (mode === "all") {
    return "已开启（非 @ 指令也能识别）";
  }
  if (mode === "at_only") {
    return "未开启（只收 @ 消息）";
  }
  return "未知（还没收到开启 / 关闭事件）";
}

/** `/status proc`：进程全套详情（仅全局超管）。 */
export function processCard(
  ctx: OpsContext,
  userId: string,
): CardResult {
  if (!isSuperAdmin(ctx, userId)) {
    return deniedCard("权限不足", "进程详情只有全局超管可以查看。", "status");
  }
  // 回滚入口（ADR-0065 第 3 条）：只有当**归档里真的还有上一个包**时才出现；
  // 动作不可逆（会把现役产物换成旧版本，必须重启才生效），所以按钮带官方二次确认弹窗。
  const target = ctx.install?.rollbackTarget();
  const rows: CardButton[][] = [
    [
      viewButton("refresh", "刷新", "status", "proc"),
      helpButton("status"),
    ],
  ];
  if (target) {
    // 回滚单独一行：动作不可逆（官方会先弹二次确认），不该和导航按钮挤在一起
    rows.push([rollbackButton(target.version, target.currentVersion)]);
  }
  return cardFromText("进程状态", processDetailLines(ctx).join("\n"), { rows });
}

/**
 * 回滚按钮（ADR-0065 第 3 条）：官方二次确认弹窗 + 回调。
 *
 * 弹窗正文必须 ≤ 40 字（超限会让**整张卡片的按钮全部消失**，见 `cardTemplate.ts`），
 * 所以这里只写「换回哪个版本」，理由留给执行后的回执卡。
 */
function rollbackButton(targetVersion: string, currentVersion: string): CardButton {
  return {
    id: "rollback",
    label: "回滚上一版",
    callbackData: encodeCallback("deploy", "rollback"),
    style: 3,
    modal: {
      content: `确认回滚 v${currentVersion} → v${targetVersion}？`,
      confirmText: "回滚",
      cancelText: "取消",
    },
  };
}

/** 群状态卡：审核员及以上可看；全局超管多一个「进程」入口。 */
export function statusCard(
  ctx: OpsContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): CardResult {
  const targetGroupId = ctx.helpers.resolveTargetGroupId(groupId, parts[1]);
  if (!targetGroupId) {
    return deniedCard(
      "运行状态",
      "需要先指定一个群：在群里直接发，或在私信里带上群号 / #群短码。",
      "status",
    );
  }
  if (!ctx.permissions.meetsInGroup(userId, targetGroupId, PermissionLevel.Moderator)) {
    const card = renderCard({
      title: "权限不足",
      lines: ["需要审核员或以上权限。"],
      rows: [[viewButton("help", "指令帮助", "help", "home")]],
    });
    return { ok: false, text: card.text, rich: card };
  }
  const config = ctx.configStore.get(targetGroupId);
  const text = [
    `**机器人**：${onOff(config.enabled)} · **消息过滤**：${onOff(
      config.wordFilterEnabled,
    )} · **入群审核**：${onOff(config.joinAuditEnabled)}`,
    `**导出功能**：${onOff(config.exportEnabled)} · **禁言时长**：${formatDurationLabel(
      config.muteDurationSeconds,
    )}`,
    `**全量消息模式**：${messageModeLabel(ctx.groupMessageMode?.get(targetGroupId))}`,
    "",
    processSummaryLine(),
  ].join("\n");
  return cardFromText("运行状态", text, {
    rows: [
      [
        viewButton("refresh", "刷新", "status", "view", targetGroupId),
        viewButton("pending", "待审批", "pending", "page", targetGroupId, 1),
        viewButton("rules", "群规则", "rules", "view", targetGroupId),
      ],
      [
        viewButton("help", "指令帮助", "help", "home"),
        actionButton("test", "自检", "/test"),
        ...(isSuperAdmin(ctx, userId) ? [procButton("进程")] : []),
      ],
    ],
    footer: [`本群：${ctx.helpers.displayGroup(targetGroupId)}`],
  });
}

const PROCESS_ARGS = new Set(["proc", "进程", "sys", "诊断", "full"]);

/** `/status` 的指令入口（回调 renderer 也走它）。 */
export function handleStatus(
  ctx: OpsContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): CommandResult {
  if (PROCESS_ARGS.has((parts[1] ?? "").trim().toLowerCase())) {
    return processCard(ctx, userId);
  }
  const scope = resolveGroupScope(ctx.helpers, {
    groupId,
    userId,
    args: parts.slice(1),
    level: PermissionLevel.Moderator,
    title: "运行状态",
    command: "/status",
    intro: () => processSummaryLine(),
    summary: (target) => groupSummary(ctx, target),
    extraButtons: isSuperAdmin(ctx, userId) ? [procButton("进程")] : [],
  });
  if (scope.kind === "card") {
    return scope.card;
  }
  return statusCard(
    ctx,
    scope.kind === "group" ? scope.groupId : groupId,
    userId,
    parts,
  );
}

/** 汇总卡里每个群的一行摘要。 */
function groupSummary(ctx: OpsContext, groupId: string): string {
  const config = ctx.configStore.get(groupId);
  return [
    `机器人${onOff(config.enabled)}`,
    `入群审核${onOff(config.joinAuditEnabled)}`,
    `待审批 ${ctx.joinAudit.pending(groupId).length} 条`,
  ].join(" · ");
}
