import { takeRollbackNotice } from "../../modules/ops/distSnapshot.js";
import { getLogger } from "../../kernel/logger.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import type { Runtime } from "../runtimeTypes.js";
import { renderCard } from "../../bot/cardTemplate.js";
import { viewButton } from "../../bot/commandKit.js";
import { startupReportText } from "../../modules/ops/healthCommands.js";
import type { MigrationResult } from "../../infra/db/migrate.js";
import {
  restartDoneCard,
  takeRestartNotice,
} from "../../modules/ops/restartNotice.js";
import { appVersion } from "../../kernel/buildInfo.js";
import { encodeCallback } from "../../bot/callbackData.js";
import { deliverCard } from "./deliverCard.js";

const log = getLogger("main");

/**
 * 启动时的「重启回执」：重启前会写一行文件，新进程起来后读走它并私信结果。
 *
 * - `manual`（指令点的）→ 发给发起人；
 * - `deploy`（部署监测自动重启）→ 发给**全部全局超管**，重点说清新旧版本。
 *
 * 投递失败只记日志：这只是一种自证手段，不能影响启动。
 */
export async function announceRestartIfAny(runtime: Runtime): Promise<void> {
  const notice = takeRestartNotice();
  if (!notice) {
    return;
  }
  const card = restartDoneCard(notice, appVersion());
  const recipients =
    notice.reason === "deploy"
      ? runtime.permissions.listSuperAdmins()
      : [notice.userId];
  if (recipients.length === 0) {
    log.warn("no recipient for restart notice", {
      reason: notice.reason ?? "manual",
    });
    return;
  }
  await deliverCard(runtime, recipients, card, "restart notice not delivered");
}

/** 停机后被守护进程拉起：告诉停机的人现在是静默，怎么恢复（ADR-0111）。 */
export async function announceKeptSilent(
  runtime: Runtime,
  userId: string,
): Promise<void> {
  await deliverCard(
    runtime,
    [userId],
    renderCard({
      title: "已停机，保持静默",
      lines: [
        "服务器已自动重新启动机器人进程，但机器人处于静默状态，不发送消息，也不处理非全局超管的消息。",
        "",
        "如需恢复，请发送 /start。",
      ],
      rows: [[viewButton("resume", "立即恢复", "stop", "resume")]],
    }),
    "kept-silent notice not delivered",
  );
}

/**
 * 启动报告：模块降级 / 数据迁移失败时私信订阅了「启动报告」话题的超管。
 *
 * 每一条都会在 `/status proc` 里常驻显示，这里只是主动告知；发送失败只记日志，
 * 通知模块自己就是降级模块时也无从发送（那种情况只剩日志与状态卡）。
 */
export async function announceStartupReport(
  runtime: Runtime,
  migration: MigrationResult | undefined,
): Promise<void> {
  const degraded = runtime.health.degraded;
  const issues = migration?.issues ?? [];
  if (degraded.length === 0 && issues.length === 0) {
    return;
  }
  log.warn("startup report: degraded state", {
    modules: degraded.map((status) => status.key),
    migrationSteps: issues.map((issue) => issue.step),
  });
  if (!runtime.health.isAllAvailable(["notify", "permissions"])) {
    log.warn("startup report not delivered: notify unavailable");
    return;
  }
  const recipients = runtime.notifications.topicSubscribers("startup");
  if (recipients.length === 0) {
    log.warn("startup report has no subscriber");
    return;
  }
  const text = startupReportText(runtime.health, migration);
  const card = renderCard({
    title: "启动报告",
    lines: text.split("\n"),
    rows: [
      [
        {
          id: "status",
          label: "查看状态",
          callbackData: encodeCallback("status", "proc"),
        },
      ],
    ],
  });
  await deliverCard(runtime, recipients, card, "startup report not delivered");
}

/**
 * 助手的回滚回执（层 4B）：新版本自检不过 → 助手换回上一版构建再启动，
 * 这里把「现在跑的是哪一版、为什么回滚」告诉超管。
 */
export async function announceRollbackIfAny(runtime: Runtime): Promise<void> {
  const notice = takeRollbackNotice();
  if (!notice) {
    return;
  }
  log.warn("started after dist rollback", {
    reason: notice.reason,
    at: notice.at,
  });
  if (!runtime.health.isAllAvailable(["notify", "permissions"])) {
    log.warn("rollback notice not delivered: notify unavailable");
    return;
  }
  const card = renderCard({
    title: "已回滚到上一版本",
    lines: [
      `${notice.reason}`,
      "",
      `当前版本：v${appVersion()} · 回滚时间 ${formatDisplayTime(new Date(notice.at))}`,
      "修复新版本后可重新部署，期间机器人以上一版本运行。",
    ],
    rows: [
      [
        {
          id: "status",
          label: "查看状态",
          callbackData: encodeCallback("status", "proc"),
        },
      ],
    ],
  });
  await deliverCard(
    runtime,
    runtime.permissions.listSuperAdmins(),
    card,
    "rollback notice not delivered",
  );
}
