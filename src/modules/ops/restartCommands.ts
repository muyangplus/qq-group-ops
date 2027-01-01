import type { KeyboardModal } from "../../infra/qq/qqOfficial.js";
import { formatUptime, runningVersionOf } from "../../kernel/buildInfo.js";
import { STARTUP_CHECK_FILE, readStartupCheckFile } from "./startupCheck.js";
import { encodeCallback } from "../../bot/callbackData.js";
import { renderCard } from "../../bot/cardTemplate.js";
import { inlineSummary } from "./restartNotice.js";
import type { OpsContext } from "./context.js";
import { deniedCard, helpButton, isSuperAdmin } from "./opsCards.js";
import {
  cardFromText,
  type CardResult,
  viewButton,
  viewButtonWithOptions,
} from "../../bot/commandKit.js";

/** 重启前的二次确认弹窗（与「恢复继承」同一套不可逆动作规范）。 */
export function confirmRestartModal(): KeyboardModal {
  return {
    content: "确认重启机器人？重启期间机器人会短暂离线（几秒），随后自动恢复。",
    confirmText: "确认重启",
    cancelText: "取消",
  };
}

function denied(title: string, text: string): CardResult {
  return deniedCard(title, text, "restart");
}

/**
 * `/restart`：打开**确认卡**（不直接重启）。
 *
 * 权限：全局超管。装配了重启钩子（`main.ts` 注入）才能用；没装配时明确拒绝，
 * 而不是把进程杀掉 —— 直接 `node dist/main.js` 起且没有进程管理器时，杀掉就再也起不来了。
 */
export function restartCard(
  ctx: OpsContext,
  userId: string,
): CardResult {
  if (!isSuperAdmin(ctx, userId)) {
    return denied("权限不足", "重启机器人仅全局超管可操作。");
  }
  const hook = ctx.restart;
  if (!hook?.available) {
    return denied(
      "重启不可用",
      "当前进程不支持重启（通常为测试环境）。",
    );
  }
  return cardFromText(
    "重启机器人",
    [
      // **本进程正在跑的**版本（`appVersion()` 读的是磁盘 —— 部署还没重启时会显示成新版本）
      `**当前版本**：v${runningVersionOf()} · 已运行 ${formatUptime(
        process.uptime() * 1000,
      )}`,
      "",
      "重启会先保存数据、正常关闭，再由重启助手启动新进程；期间约 5 秒无法响应。",
      "启动前会先自检新版本：如无法启动，则**不切换版本**，并回滚到上一个可用的构建。",
      "点击「确认重启」会填入 `/restart now`，发送后才会重启；重启助手启动失败时**不会**关闭机器人。",
      "**手动重启不限次数**（同一版本可重复尝试）；部署监测的自动重试对同一版本仅尝试一次。",
    ].join("\n"),
    {
      rows: [
        [
          viewButtonWithOptions(
            "confirm",
            "确认重启",
            encodeCallback("restart", "go"),
            { modal: confirmRestartModal() },
          ),
          helpButton("restart"),
        ],
      ],
    },
  );
}

/**
 * 回调：`cb:restart:go` —— 真正安排重启（回执卡先发出去，几秒后进程退出）。
 *
 * 退出**之前**会先跑一次自检（`main.ts` 的流程）：跑不过就不退出、把坏构建换回上一版，
 * 并私信一张带「强制重启 / 再次检查」的取消卡。传 `force` = 跳过自检（失败卡上的「强制重启」）。
 */
export function restartNowCard(
  ctx: OpsContext,
  userId: string,
  replyGroupId?: string,
  options: { force?: boolean } = {},
): CardResult {
  if (!isSuperAdmin(ctx, userId)) {
    return denied("权限不足", "重启机器人仅全局超管可操作。");
  }
  const hook = ctx.restart;
  if (!hook?.available) {
    return denied("重启不可用", "当前进程不支持重启。");
  }
  const force = options.force === true;
  const accepted = hook.request({
    requestedBy: userId,
    reason: "manual",
    ...(force ? { force: true } : {}),
  });
  if (!accepted) {
    return denied("重启失败", "重启请求被拒绝，请查看启动日志。");
  }
  const notice = ctx.helpers.mention(replyGroupId, userId);
  const card = renderCard({
    title: force ? "强制重启中" : "正在重启",
    lines: [
      force
        ? `${notice}已跳过自检，几秒内机器人会短暂离线。`
        : `${notice}正在重启：先自检新版本，通过后几秒内机器人会短暂离线，随后自动恢复。`,
      "",
      "完成后会私信发送回执（版本和耗时）。若自检未通过，机器人会**保持当前版本**并私信说明原因（附「强制重启 / 再次检查」按钮）。",
    ],
    rows: [
      [
        viewButton("refresh", "重启后查看进程", "status", "proc"),
        helpButton("restart"),
      ],
    ],
  });
  return { ok: true, text: card.text, rich: card };
}

/** 回调：`cb:restart:again` —— 只跑一次退出前自检，不重启。 */
export function restartCheckCard(
  ctx: OpsContext,
  userId: string,
): CardResult {
  if (!isSuperAdmin(ctx, userId)) {
    return denied("权限不足", "重启自检仅全局超管可操作。");
  }
  const hook = ctx.restart;
  if (!hook?.available) {
    return denied("自检不可用", "当前进程不支持重启自检。");
  }
  const result = hook.preflight();
  if (!result) {
    return denied("自检不可用", "重启自检不可用（通常为测试环境）。");
  }
  if (result.ok) {
    return cardFromText(
      "自检通过",
      [
        "新版本能正常初始化（配置、数据库、建表和各模块加载均已通过）。",
        "",
        "可点击「确认重启」切换到新版本；重启前会**再次检查**（不影响运行）。",
      ].join("\n"),
      {
        rows: [
          [
            viewButtonWithOptions(
              "run",
              "确认重启",
              encodeCallback("restart", "go"),
              { modal: confirmRestartModal() },
            ),
            helpButton("restart"),
          ],
        ],
      },
    );
  }
  const card = renderCard({
    title: "自检不通过",
    lines: [
      `**原因**：${result.reason ?? "未知（详见 data/startup-check.json）"}`,
      ...(result.summary
        ? ["**自检结果**：", "```json", inlineSummary(result.summary), "```"]
        : []),
      "",
      "机器人仍在当前版本上运行，未重启。修复后可点击「再次检查」；",
      "**手动重试不限次数**（「重新检查并重启」）；如需直接运行新版本，可点击「强制重启」跳过自检。",
    ],
    rows: [
      [
        viewButton("retry", "重新检查并重启", "restart", "go"),
        viewButton("report", "自检结果", "restart", "detail"),
      ],
      [
        viewButton("force", "强制重启", "restart", "force"),
        viewButton("again", "再次检查", "restart", "again"),
      ],
      [helpButton("restart")],
    ],
  });
  return { ok: false, text: card.text, rich: card };
}

/** 「自检结果」正文上限：超过就截断并提示去看服务器上的文件。 */
export const STARTUP_CHECK_BODY_MAX = 1500;

/**
 * 回调：`cb:restart:detail` —— 把 `data/startup-check.json` 的原文发过来。
 *
 * 为什么单独一张卡：失败卡正文只内联一段紧凑 JSON（太长容易被客户端截），
 * 而「到底哪一步没过」要看完整原文 —— 所以卡上一个按钮，点了就私信全文。
 * 原文异常长时（例如 degraded 列表很长）只发前 1500 字并提示用别的方式取，避免整条被拒收。
 */
export function startupCheckCard(
  ctx: OpsContext,
  userId: string,
  options: { file?: string } = {},
): CardResult {
  if (!isSuperAdmin(ctx, userId)) {
    return denied("权限不足", "查看自检结果仅全局超管可操作。");
  }
  const summary = readStartupCheckFile(options.file);
  if (!summary) {
    return cardFromText(
      "无法读取自检结果",
      [
        `文件 \`${options.file ?? STARTUP_CHECK_FILE}\` 不存在或不是合法 JSON。`,
        "",
        "常见原因：自检进程在写入文件前已退出（例如模块加载阶段出错），",
        "或该结果已被后续成功的启动覆盖或删除。可点击「重新检查并重启」重新自检。",
      ].join("\n"),
      {
        rows: [
          [viewButton("retry", "重新检查并重启", "restart", "go")],
          [helpButton("restart")],
        ],
      },
    );
  }
  const raw = JSON.stringify(summary, null, 2);
  const truncated = raw.length > STARTUP_CHECK_BODY_MAX;
  const card = renderCard({
    title: "自检结果",
    lines: [
      `**文件**：\`${options.file ?? STARTUP_CHECK_FILE}\``,
      `**结论**：${summary.ok === true ? "通过" : "不通过"}${summary.at !== undefined ? ` · 写入时间 ${String(summary.at)}` : ""}`,
      "",
      "```json",
      truncated ? `${raw.slice(0, STARTUP_CHECK_BODY_MAX)}…` : raw,
      "```",
      ...(truncated
        ? [`正文超过 ${STARTUP_CHECK_BODY_MAX} 字，已截断；完整内容请在服务器上查看该文件。`]
        : []),
    ],
    rows: [
      [viewButton("retry", "重新检查并重启", "restart", "go")],
      [helpButton("restart")],
    ],
  });
  return { ok: summary.ok !== false, text: card.text, rich: card };
}
