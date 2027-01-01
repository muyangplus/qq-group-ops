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
            "届时将自动重启以加载新版本；重启期间机器人约数秒不可用，重启完成后会私信发送回执。",
            "如需改期，请点击「取消自动重启」（同一版本不再提醒）；如需立即生效，请点击「立即重启」。",
          ]
        : [
            "**自动重启已关闭**，届时**不会**自动重启，请手动重启以加载新版本。",
            "",
            "点击下方的「立即重启」可立即切换到新版本；重启期间机器人约数秒不可用，完成后会私信发送回执。",
            "如暂不更新，请点击「取消自动重启」（同一版本不再提醒，部署更新的版本后会重新提醒）。",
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
    title: "自动重启失败",
    lines: [
      `**新版本**：v${targetVersion}（服务器上已就绪）`,
      "**自动重启失败了**：机器人仍在运行旧版本，会在 5 分钟后重试。",
      "可点击下方的「立即重启」手动重试，或检查启动日志 / `data/restart-failed.json`。",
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
    title: "版本号已变更，但代码未变更",
    lines: [
      `**服务器上的版本**：v${targetVersion}`,
      `**当前运行**：v${currentVersion}（dist/ 指纹与运行时完全一致）`,
      "",
      "**可能是上传被跳过（回滚过？），请检查 `dist/`**：当前的 `dist/` 与当前进程加载的内容完全一致，",
      "说明新版本的代码未实际部署（常见原因为回滚后 FTP 同步状态跳过了上传）。",
      "",
      "发现新版本的功能不会生效，**也不会**为它重启。请在服务器上确认 `dist/` 的内容与版本号一致",
      "（`grep -c` 三个关键词），必要时手动清除 `ftp-sync-state-*.json` 再重新发布。",
    ],
    rows: [
      [procButton()],
    ],
  });
}
