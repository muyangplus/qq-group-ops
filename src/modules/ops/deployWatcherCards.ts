import { viewButton } from "../../bot/commandKit.js";
import { renderCard } from "../../bot/cardTemplate.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import type { DeployPending } from "./deployTypes.js";
import { procButton } from "./opsCards.js";

/**
 * 「发现新版本」卡：说清「发生了什么 / 什么时候重启 / 你能做什么」。
 *
 * **两版文案**（ADR-0065：提醒与自动重启解耦）：
 * - `AUTO_RESTART_ON_DEPLOY` 开着 → 含计划重启时间；
 * - 关着 → 明确写「自动重启已关闭，请手动重启加载新版本」，到点**不会**动手；
 *   按钮不变（同一目标版本仍然只提醒一次）。
 */
export function newDeployCard(
  pending: DeployPending,
  autoRestart: boolean,
): RichMessage {
  return renderCard({
    title: "发现新版本",
    lines: [
      `**服务器上**：v${pending.targetVersion}（已就绪）`,
      `**当前运行**：v${pending.currentVersion}`,
      ...(autoRestart
        ? [
            `**自动重启**：${formatDisplayTime(new Date(pending.deadlineAt))}`,
            "",
            "到点会自动重启加载新版本；重启期间机器人约几秒不可用，重启完成后会私信你一条回执。",
            "想改期就点「取消自动重启」（同一版本不会再提醒），想马上生效就点「立即重启」。",
          ]
        : [
            "**自动重启已关闭**，到点**不会**自动重启 —— 请手动重启加载新版本。",
            "",
            "点下面的「立即重启」现在就能换到新版本；重启期间机器人约几秒不可用，完成后会私信你一条回执。",
            "想先不动，就点「取消自动重启」（同一版本不会再提醒，部署了更新的版本才会重新提醒）。",
          ]),
    ],
    rows: [
      [
        viewButton("cancel", "取消自动重启", "deploy", "cancel"),
        viewButton("now", "立即重启", "deploy", "now"),
      ],
      [procButton()],
    ],
  });
}

/** 自动重启没被受理（5 分钟后重试）。 */
export function restartRejectedCard(targetVersion: string): RichMessage {
  return renderCard({
    title: "自动重启没成功",
    lines: [
      `**新版本**：v${targetVersion}（服务器上已就绪）`,
      "**自动重启失败了**：机器人仍在运行旧版本，会在 5 分钟后重试。",
      "可以点下面的「立即重启」手动重试，或检查启动日志 / `data/restart-failed.json`。",
    ],
    rows: [[viewButton("now", "立即重启", "deploy", "now"), procButton()]],
  });
}

/**
 * 「版本号变了但 `dist` 指纹没变」的提示卡（ADR-0065 第 6 条：不允许再静默）。
 *
 * 这是**版本号骗人**的典型现场：`package.json` 已经落地，`dist/**` 却还是旧的
 * （0.27.3 真机就这么来的 —— `grep -c boundGroupIds dist/adminApi/backend.js` 是 0）。
 * 所以不再只记一行日志，而是私信超管去查「是不是上传被跳过（回滚过？）」。
 */
export function buildUnchangedCard(targetVersion: string, currentVersion: string): RichMessage {
  return renderCard({
    title: "版本号变了，但代码没变",
    lines: [
      `**服务器上的版本**：v${targetVersion}`,
      `**当前运行**：v${currentVersion}（dist/ 指纹与运行时完全一致）`,
      "",
      "**可能是上传被跳过（回滚过？），请检查 `dist/`**：现在的 `dist/` 与当前进程加载的产物一模一样，",
      "说明新版本的代码并没有真的落地（典型是「回滚过 + FTP 同步状态把上传跳过了」）。",
      "",
      "发现新版本的功能不会生效，**也不会**为它重启。请在服务器上确认 `dist/` 的内容与版本号对得上",
      "（`grep -c` 三个关键词），必要时手工清掉 `ftp-sync-state-*.json` 再重新发布。",
    ],
    rows: [
      [procButton()],
    ],
  });
}
