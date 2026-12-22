import type { CardResult, CommandResult } from "../../bot/support.js";
import { aliasCard } from "../profile/aliasCommands.js";
import { whoisCard } from "../identity/whoisCommands.js";
import { handleProfile } from "../profile/profileCommands.js";
import { handleTestAt, handleTestMenu } from "../guide/testCommands.js";
import {
  handleNotify,
  notifyCard,
  notifyTestCard,
  notifyToggleCard,
} from "../notifications/notifyCommands.js";
import type { AdminCommandContext, CommandHelpers } from "../../bot/context.js";
import {
  ActivityStatus,
  PermissionLevel,
  PlatformLevel,
} from "../../kernel/enums.js";
import { distFingerprint, formatBytes, formatUptime, onDiskVersion, processStartedAt, runningBuildInfo, runningVersionOf } from "../../kernel/buildInfo.js";
import { moduleStatusLines } from "./healthCommands.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import type { KeyboardModal } from "../../infra/qq/qqOfficial.js";
import { encodeCallback, extractPageToken, pageCallback } from "../../bot/callbackData.js";
import {
  escapeCardText,
  quoteCardLines,
  renderCard,
  type CardButton,
  type CardButtonStyle,
} from "../../bot/cardTemplate.js";
import {
  JoinDecisionMode,
  type JoinDecisionMode as JoinDecisionModeType,
} from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import type { AuditLog } from "../audit/audit.js";
import { ActivityCardService } from "../activity/activityCards.js";
import type {
  ActivityCardInput,
  ActivityExportLike,
  ActivityStatsLike,
} from "../activity/activityCards.js";
import { code as activityCode, formatCloseAt } from "../activity/activityCards.js";
import { ActivityRuleError } from "../activity/activity.js";
import type {
  Activity,
  ActivityLink,
  ActivityRegistration,
  ActivityService,
  ActivityWaitlistEntry,
} from "../activity/activity.js";
import type { ActivityNotificationService } from "../activity/activityNotifications.js";
import type { DisplayNameService } from "../identity/displayNames.js";
import type { MemberRoster } from "../profile/memberRoster.js";
import {
  DEFAULT_GROUP_ID,
  type EffectiveGroupConfig,
  type GroupConfigOverride,
  type GroupConfigStore,
} from "../rules/groupConfig.js";
import { findHelpTopic, type HelpTopic } from "../guide/helpTopics.js";
/** 关键词单条上限（与卡片标准一致：太长会挤爆按钮）。 */
const RULE_KEYWORD_MAX_LENGTH = 50;
import {
  buildMenu,
  buildUnknownCommandMenu,
  findMenuSection,
  resolveMenuAccess,
  type MenuContext,
} from "../guide/menu.js";
import type { RichMessage, RichMessageSender } from "../../bot/richMessages.js";
import { buildTestMenuCard, TEST_MENU_PAGE_COUNT } from "../guide/testMenu.js";
import type { JoinRuleEvaluator } from "../join/joinRules.js";
import type { GroupMessageModeRegistry } from "../rules/groupMessageMode.js";
import type { IdentityMapService } from "../identity/identityMap.js";
import type { JoinApprovalService } from "../join/joinApproval.js";
import { EXPIRY_ACTOR_ID, type JoinAuditService, type JoinRequest } from "../join/joinAudit.js";
import type { JoinRequestSyncService } from "../join/joinAuditSync.js";
import {
  CLASS_ALIAS_KIND_LABELS,
  type ClassAliasService,
} from "../profile/classAliases.js";
import { NOTIFY_SCOPE_ALL, type NotificationService } from "../notifications/notifications.js";
import { readRollbackNotice } from "./distSnapshot.js";
import { readRestartFailure } from "./restartNotice.js";
import { describeStopUntil } from "./stop.js";
import type { PermissionService } from "../permissions/permissions.js";
import { formatParseNotes, parseProfileInput } from "../profile/profileParser.js";
import {
  normalizeYear,
  PROFILE_ENTRY_YEARS,
  UserProfileError,
  yearFromStudentId,
  type UserProfile,
  type UserProfileField,
  type UserProfileService,
} from "../profile/userProfiles.js";

import {
  actionButton,
  ACTIVITY_NOTIFY_FIELDS,
  ACTIVITY_SET_USAGE,
  ACTIVITY_USAGE,
  ALIAS_USAGE,
  AT_ALL_PROBES,
  bindingFailureText,
  cardFromText,
  clampLimit,
  CLEAR_WORDS,
  confirmRuleResetModal,
  DEFAULT_AUDIT_LIMIT,
  formatEffectiveConfig,
  formatError,
  formatGroupList,
  formatList,
  formatTime,
  GLOBAL_RULES_DENIED,
  GLOBAL_RULES_SET_USAGE,
  GLOBAL_TARGETS,
  GROUP_SUPER_ROLES,
  indentBlock,
  isAllScope,
  isGlobalTarget,
  isRosterField,
  isToggleOn,
  isToggleValue,
  listGroupOf,
  MAX_AUDIT_LIMIT,
  MAX_MUTE_DURATION_SECONDS,
  normalize,
  normalizeRulePanel,
  NOTIFY_ALL_WORDS,
  NOTIFY_PERMISSION_DENIED,
  NOTIFY_USAGE,
  parseCloseAt,
  parseDuration,
  parseJoinDecision,
  parsePunishActions,
  parseLink,
  parseLinks,
  parseList,
  parseListItems,
  parseMentionTarget,
  parsePositiveInt,
  parseRuleSetting,
  parseSignupPage,
  parseToggle,
  parseYearList,
  PERM_USAGE,
  PROFILE_FIELD_ALIASES,
  PROFILE_FIELD_LABELS,
  PROFILE_USAGE,
  requireValidRegex,
  rosterModeButton,
  RULE_COLLEGE_PAGE_SIZE,
  RULE_FIELD_LABELS,
  RULE_FIELD_SHORT_LABELS,
  RULE_FIELDS_HELP,
  RULE_KEYWORD_PAGE_SIZE,
  RULE_PANEL_FIELDS,
  ruleChoiceButton,
  ruleDeleteLabel,
  ruleFieldLabel,
  ruleFieldShortLabel,
  RulePanelId,
  RULES_ADD_USAGE,
  RULES_DEL_USAGE,
  RULES_SET_USAGE,
  ruleToggleButton,
  RuleToggleSpec,
  stripMarkdownForText,
  TOGGLE_OFF,
  TOGGLE_ON,
  viewButton,
  viewButtonWithOptions,
  WHOIS_MENTION_HINT,
  WHOIS_USAGE,
} from "../../bot/support.js";

const log = getLogger("status-commands");

/**
 * `/status` 状态总览卡（群 / 用户 / 待审批 / 全量消息模式 + 刷新与入口按钮），
 * 底部追加一行**进程精简信息**；`/status proc` 出进程全套详情（仅全局超管）。
 */

/** 数据库目标的展示写法（postgres 只显示 host/db，**不打印 URL 里的口令**）。 */
function databaseLabel(
  settings: DiagnosticsSettings,
  detail: boolean,
): string {
  const target = settings.databaseTarget;
  if (target.driver === "memory") {
    return "memory（不落盘）";
  }
  if (target.driver === "sqlite") {
    return detail ? `sqlite · ${target.path}` : "sqlite";
  }
  try {
    const url = new URL(target.url);
    const where = `${url.hostname}${url.pathname}`;
    return detail ? `postgres · ${where}（口令已隐藏）` : "postgres";
  } catch {
    return detail ? "postgres（URL 解析失败，已隐藏）" : "postgres";
  }
}

type DiagnosticsSettings = NonNullable<
  AdminCommandContext["diagnostics"]
>["settings"];

/** 运行模式：与 `runtime.mode` 同一判据（有凭据 = official）。 */
function runtimeModeLabel(settings: DiagnosticsSettings): string {
  const mode =
    settings.qqBotAppId.length > 0 && settings.qqBotClientSecret.length > 0
      ? "official"
      : "fake";
  return `${mode} · 事件通道 ${settings.eventMode}`;
}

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

/** 保留天数的中文写法：`-1` = 永久保留；`0` = 关闭（各字段语义不同，用 zeroLabel 区分）。 */
function retentionLabel(days: number, zeroLabel: string): string {
  if (days < 0) {
    return "永久保留";
  }
  return days === 0 ? zeroLabel : `${days} 天`;
}

/** 「全量消息模式」的中文解释（用户最常需要确认的一项）。 */function messageModeLabel(mode: string | undefined): string {
  if (mode === "all") {
    return "已开启（非 @ 指令也能识别）";
  }
  if (mode === "at_only") {
    return "未开启（只收 @ 消息）";
  }
  return "未知（还没收到开启 / 关闭事件）";
}

/** 群状态卡底部那行精简进程信息（细节进 `/status proc`）。 */
export function processSummaryLine(ctx: AdminCommandContext): string {
  const parts = [
    // 用**启动时固化**的运行版本，不用现读磁盘的版本：部署替换 `dist/` 之后两者会不一样
    // （真机反馈「版本上下不一致」），而那行说的是「这个进程跑的是哪一版」。
    `v${runningVersionOf()}`,
    `已运行 ${formatUptime(process.uptime() * 1000)}`,
    `内存 ${formatBytes(process.memoryUsage().rss)}`,
  ];
  return `**进程**：${parts.join(" · ")}`;
}

/** 回滚回执里的自检结果（`RollbackNotice.check`）抽成半句话；没有就留空。 */
function describeRollbackCheck(check: unknown): string {
  if (typeof check !== "object" || check === null) {
    return "";
  }
  const record = check as Record<string, unknown>;
  if (typeof record.error === "string" && record.error.length > 0) {
    return `；自检错误：${record.error}`;
  }
  const issues = Array.isArray(record.migrationIssues)
    ? record.migrationIssues.length
    : 0;
  const degraded = Array.isArray(record.degraded) ? record.degraded.length : 0;
  const parts: string[] = [];
  if (issues > 0) {
    parts.push(`迁移问题 ${issues} 条`);
  }
  if (degraded > 0) {
    parts.push(`降级模块 ${degraded} 个`);
  }
  return parts.length > 0
    ? `；自检结果：${parts.join(" · ")}（详见 \`data/rollback-notice.json\`）`
    : "";
}

/** 进程全套详情（`/status proc`，仅全局超管）。 */
function processDetailLines(ctx: AdminCommandContext): string[] {
  const mem = process.memoryUsage();
  // **三个版本来源分开写清楚**（真机反馈「版本上下不一致」）：它们的含义完全不同，
  // 混在一个 `**版本**` 里就会自相矛盾 ——
  //   ① 运行版本 = 本进程启动时固化的那份（「现在跑的是哪份代码」）；
  //   ② 磁盘版本 = 现读 `dist/build-info.json`（「磁盘上是哪份」，替换后重启才生效）；
  //   ③ 部署记账 = 安装器 `deploy-state`（「上次应用过哪个包」，与运行版本可能不一致：
  //      应用了还没重启 / 新版本没起来被助手回滚了）。
  const runningVersion = runningVersionOf();
  const lines = [
    `**运行版本**：v${runningVersion}（本进程启动时固化）· 已运行 ${formatUptime(process.uptime() * 1000)}`,
    `**启动时间**：${formatDisplayTime(processStartedAt())}`,
    `**运行环境**：Node ${process.version} · ${process.platform}/${process.arch} · 进程号 ${process.pid}`,
    `**内存占用**：${formatBytes(mem.rss)}（堆 ${formatBytes(
      mem.heapUsed,
    )} / ${formatBytes(mem.heapTotal)}）`,
    `**待审批申请**：${ctx.joinAudit.pendingCount()} 条`,
  ];
  // 停机 / 静默（ADR-0070）：静默中只有超管的消息会被处理 —— 这是排查「机器人怎么不理人」的第一线索
  if (ctx.stop?.silenced() === true) {
    const state = ctx.stop.current();
    lines.push(
      `**停机 / 静默**：静默中（到 ${state ? describeStopUntil(state) : "未知"}）—— **非超管的消息一律不处理**，\`/start\` 恢复`,
    );
  }
  // 构建自证（ADR-0065）：跑的是哪份产物（指纹）、哪次构建（commit），以及和磁盘上那份是否一致。
  const buildInfo = runningBuildInfo();
  const diskVersion = onDiskVersion();
  if (buildInfo) {
    const diskFingerprint = distFingerprint();
    const same =
      diskFingerprint !== undefined && diskFingerprint === buildInfo.distFingerprint;
    lines.push(
      `**构建自证**：指纹 ${buildInfo.distFingerprint ?? "unknown"}${
        buildInfo.commit.length > 0 ? ` · commit ${buildInfo.commit}` : ""
      }${buildInfo.builtAt.length > 0 ? ` · 构建于 ${formatDisplayTime(new Date(buildInfo.builtAt))}` : ""}`,
      `**磁盘产物**：v${diskVersion} · ${
        diskFingerprint === undefined
          ? "读不到 dist/ 指纹（源码运行？）"
          : same
            ? "指纹与运行中的一致"
            : "指纹与运行中的**不一致**（磁盘已被新版本替换，重启后才生效）"
      }`,
    );
  } else {
    lines.push(
      `**构建自证**：（没有 \`dist/build-info.json\`：源码运行或老产物包）`,
      `**磁盘产物**：v${diskVersion}`,
    );
  }
  const diagnostics = ctx.diagnostics;
  if (!diagnostics) {
    lines.push("**运行配置**：（未装配诊断依赖，只显示进程自身信息）");
    lines.push("", ...moduleStatusLines(ctx.health, undefined));
    return lines;
  }
  // 部署记账（ADR-0065）：安装器记的「上次应用过哪个包」——它与会话里的**运行版本**可能不一致，
  // 而不一致本身就是最重要的运维信息（应用了没重启 / 新版本没起来被回滚），所以显式写出来。
  const applied = ctx.install?.appliedVersion() ?? "";
  const target = ctx.install?.rollbackTarget();
  if (applied.length > 0 || target) {
    lines.push(
      `**部署记账**：${applied.length > 0 ? `上次应用的包 v${applied}` : "没有记账"}${
        target ? ` · 可回滚到 v${target.version}（包在 \`data/packages/\`）` : ""
      }`,
    );
  }
  if (applied.length > 0 && applied !== runningVersion) {
    lines.push(
      `⚠️ **记账与运行版本不一致**：正在跑的是 v${runningVersion}，记账是 v${applied} —— 常见两类：` +
        `① 包应用了但**还没重启**；② 新版本**没起来、已被助手回滚**（看下一行与 \`data/restart-failed.json\`）。`,
    );
  }
  // 助手回滚过 / 重启失败过的话（层 4B）：把「什么时候、为什么」直接摊在卡上 ——
  // 这就是上面那种不一致的答案（`data/rollback-notice.json` 是读后即删的回执，留证看 restart-failed）。
  const rollback = readRollbackNotice();
  if (rollback) {
    lines.push(
      `**最近一次回滚**：${formatDisplayTime(new Date(rollback.at))} —— ${rollback.reason}${describeRollbackCheck(rollback.check)}`,
    );
  } else {
    const failure = readRestartFailure();
    if (failure?.reason !== undefined && failure.reason.length > 0) {
      // **带上时间**：`data/restart-failed.json` 是留证文件、不会被自动删，不带时间会让
      // 两周前的一次失败看起来像刚发生的（真机上就差点被误读）。留证文件本身写在括号里。
      const at =
        typeof failure.at === "string" && failure.at.length > 0
          ? `${formatDisplayTime(new Date(failure.at))} —— `
          : "";
      lines.push(
        `**最近一次重启失败**：${at}${failure.reason}（留证 \`data/restart-failed.json\`）`,
      );
    }
  }
  const settings = diagnostics.settings;
  // 保留期 / 时区 / 首次菜单都是**热改项**（ADR-0066）：显示**生效值**而不是内置默认，
  // 否则 `/config` 改过之后这里会自相矛盾（真机验收项：「/status proc 与真实部署一致」）。
  const hot = <K extends
    | "rawMessageRetentionDays"
    | "auditLogRetentionDays"
    | "displayTimezone"
    | "menuFirstPush">(
    key: K,
  ) => ctx.platform?.get(key) ?? settings[key];
  const notify = ctx.notifications?.stats();
  const queue = diagnostics.writeQueue;
  lines.push(
    `**运行模式**：${runtimeModeLabel(settings)}`,
    `**数据库**：${databaseLabel(settings, true)}`,
    `**待写数据库**：${queue.pending} 条待写 · ${queue.failures} 条失败${
      queue.lastError ? ` · 最近错误：${queue.lastError}` : ""
    }`,
    `**通知订阅**：${
      notify
        ? `${notify.subscribers} 人 · 投递记录 ${notify.deliveries} 条`
        : "未启用"
    }`,
    `**日志与保留**：日志 ${settings.logLevel} · 时区 ${hot(
      "displayTimezone",
    )} · 原文 ${retentionLabel(hot("rawMessageRetentionDays"), "不保存")} · 审计 ${retentionLabel(
      hot("auditLogRetentionDays"),
      "不清理",
    )}`,
    `**管理员**：${settings.adminUserIds.length} 人 · 首次菜单 ${hot("menuFirstPush")}`,
  );
  // 层 1 / 层 3 的可见性：哪些模块降级了、哪些迁移步骤失败了（含「重试加载」按钮）
  lines.push("", ...moduleStatusLines(ctx.health, diagnostics.migration));
  return lines;
}

/** `/status proc`：进程全套详情（仅全局超管）。 */
export function processCard(
  ctx: AdminCommandContext,
  userId: string,
): CardResult {
  if (
    !ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)
  ) {
    const card = renderCard({
      title: "权限不足",
      lines: ["进程详情只有全局超管可以查看。"],
      rows: [[viewButton("help", "指令帮助", "help", "topic", "status")]],
    });
    return { ok: false, text: card.text, rich: card };
  }
  // 回滚入口（ADR-0065 第 3 条）：只有当**归档里真的还有上一个包**时才出现；
  // 动作不可逆（会把现役产物换成旧版本，必须重启才生效），所以按钮带官方二次确认弹窗。
  const target = ctx.install?.rollbackTarget();
  const rows: CardButton[][] = [
    [
      viewButton("refresh", "刷新", "status", "proc"),
      viewButton("help", "指令帮助", "help", "topic", "status"),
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

export function statusCard(
  ctx: AdminCommandContext,
    groupId: string | undefined,
    userId: string,
    parts: readonly string[],
  ): CardResult {
    const targetGroupId = ctx.helpers.resolveTargetGroupId(groupId, parts[1]);
    if (!targetGroupId) {
      const card = renderCard({
        title: "运行状态",
        lines: ["需要先指定一个群：在群里直接发，或在私信里带上群号 / #群短码。"],
        rows: [[viewButton("help", "指令帮助", "help", "topic", "status")]],
      });
      return { ok: false, text: card.text, rich: card };
    }
    if (
      !ctx.permissions.meetsInGroup(userId, targetGroupId, PermissionLevel.Moderator)
    ) {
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
      `**全量消息模式**：${messageModeLabel(
        ctx.groupMessageMode?.get(targetGroupId),
      )}`,
      "",
      processSummaryLine(ctx),
    ].join("\n");
    const isSuperAdmin = ctx.permissions.meetsGlobal(
      userId,
      PlatformLevel.GlobalSuperAdmin,
    );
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
          ...(isSuperAdmin
            ? [viewButton("proc", "进程", "status", "proc")]
            : []),
        ],
      ],
      footer: [`本群：${ctx.helpers.displayGroup(targetGroupId)}`],
    });
  }

/** `/status` 的指令入口（回调 renderer 也走它）。 */
export function handleStatus(
  ctx: AdminCommandContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): CommandResult {
  const arg = (parts[1] ?? "").trim().toLowerCase();
  if (
    arg === "proc" ||
    arg === "进程" ||
    arg === "sys" ||
    arg === "诊断" ||
    arg === "full"
  ) {
    return processCard(ctx, userId);
  }
  return statusCard(ctx, groupId, userId, parts);
}
