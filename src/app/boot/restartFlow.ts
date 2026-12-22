import { restoreDistFromBackup } from "../../modules/ops/distSnapshot.js";
import {
  FailedVersionGuard,
  runRestartPreflight,
} from "../../modules/ops/restartPreflight.js";
import { getLogger } from "../../kernel/logger.js";
import type { Runtime } from "../runtimeTypes.js";
import { renderCard } from "../../bot/cardTemplate.js";
import { DeployWatcher } from "../../modules/ops/deployWatcher.js";
import {
  preflightFailedCard,
  writeRestartNotice,
} from "../../modules/ops/restartNotice.js";
import type {
  RestartRequestHandler,
  RestartRequestInfo,
} from "../../modules/ops/restart.js";
import { onDiskVersion, runningVersionOf } from "../../kernel/buildInfo.js";
import { encodeCallback } from "../../bot/callbackData.js";
import { spawnRespawnHelper } from "../../modules/ops/respawn.js";
import { formatError } from "../../kernel/errors.js";
import { deliverCard } from "./deliverCard.js";

/** `/restart` 退出前的固定延迟：留时间把「正在重启」的回执卡片发出去。 */
const RESTART_EXIT_DELAY_MS = 2_000;
/** `/stop` 退出前的延迟：让「正在停机」回执先发出去（与重启同理）。 */
const STOP_EXIT_DELAY_MS = 1_500;

const log = getLogger("main");

/** `/stop` 的请求信息。 */
export interface StopRequest {
  requestedBy: string;
  reason?: string | undefined;
}

/** 重启 / 停机流程的入口（命令层与部署监测只看到这两个函数）。 */
export interface RestartFlow {
  restart: RestartRequestHandler;
  stop(info: StopRequest): boolean;
}

export function createRestartFlow(options: {
  runtime: Runtime;
  deployWatcher: DeployWatcher;
  /** 与 SIGTERM 相同的优雅关闭（最后会退出进程）。 */
  shutdown: () => Promise<void>;
}): RestartFlow {
  const { runtime, deployWatcher, shutdown } = options;
  /** 自检不过的构建（进程内记忆）：部署监测不再对同一版本反复尝试。 */
  const failedVersions = new FailedVersionGuard();
  /** 单飞闸：有重启流程在跑（或已排好、正等退出）时为 `true`。 */
  let restartFlowInFlight = false;

  /**
   * `/restart` 的落点（**自我重启模式**）：**先自检**，通过才拉起 `scripts/respawn.mjs`
   * （等旧 PID 消失 → 释放端口/句柄 → 启动新进程），确认助手起来后写重启回执，
   * 再走与 SIGTERM 相同的优雅关闭并退出。
   *
   * 自检放在**退出之前**是关键：跑不过就**不退出** —— 最坏情况只是「这次重启没生效」，
   * 而不是「旧进程已经退出、新进程又起不来 → 机器人没了」。失败时顺手把坏构建换回上一版
   * （现役 `dist/` 挪进 `data/dist-broken/`），私信带「强制重启 / 再次检查」的取消卡，
   * 并让部署监测别再重试同一个目标版本。
   *
   * 手动再发 `/restart` 会**再检查一次**；「强制重启」按钮（`force`）才跳过自检。
   *
   * 同一时刻只允许一条流程在跑（单飞闸，见 `runRestartFlow`）—— 手动重启与部署自动重启
   * 是两条独立入口，可能撞车。
   */
  const restart: RestartRequestHandler = (info) => {
    void runRestartFlow(info).catch((error: unknown) => {
      // 兜底：流程里任何意料之外的错误都不能变成 unhandled rejection（这里原本是裸 `void`）。
      const detail = formatError(error);
      log.error("restart flow failed", {
        requestedBy: info.requestedBy,
        reason: info.reason ?? "manual",
        error: detail,
      });
      deployWatcher.blockVersion(info.targetVersion ?? onDiskVersion(), detail);
      void announceRestartAbort(info, detail);
    });
  };

  /**
   * `/stop` 的落点（ADR-0070）：**优雅关闭并退出，不自启**。
   *
   * 与 `/restart` 的区别只有一件事：**不拉自我重启助手** —— 进程退出后就停在那儿，
   * 要靠人工（或你自己的 systemd / pm2 / docker）再拉起来。所以：
   * ① 先写 `data/stop-state.json` 留痕（下次启动能看出「上次是被 /stop 停的」）；
   * ② 延迟一小会儿再退出，让「正在停机」回执卡片先发出去（与重启同一个理由）。
   */
  const stop = (info: StopRequest): boolean => {
    log.warn("stop requested: shutting down without respawn", {
      requestedBy: info.requestedBy,
      reason: info.reason ?? "manual",
    });
    runtime.stop.markStopped({
      by: info.requestedBy,
      reason: info.reason ?? "manual",
    });
    setTimeout(() => {
      void shutdown();
    }, STOP_EXIT_DELAY_MS);
    return true;
  };

  /**
   * 单飞闸：**同一时刻只允许一条重启流程在跑**。
   *
   * 手动 `/restart`（指令层）与部署监测的自动重启是两条独立入口，都会被 `restart`
   * 接住，可能撞在同一时刻 —— 真机报过「手动重启后又自己重启一次」。第二条直接放行掉，
   * 免得拉起两个 `scripts/respawn.mjs`、写出两条重启回执、把进程拉起两次。
   *
   * 闸门只在**没走成**时复位（自检没过 / 助手起不来）：真排好了重启就一直关着 ——
   * 旧进程还要两三秒才退出，这段时间再来一条请求就是「第二次重启」。
   * 手动重试因此不受影响（那些路径都会把闸门放开）。
   */
  async function runRestartFlow(info: RestartRequestInfo): Promise<void> {
    if (restartFlowInFlight) {
      log.warn("restart request ignored: another restart flow is running", {
        requestedBy: info.requestedBy,
        reason: info.reason ?? "manual",
        targetVersion: info.targetVersion ?? onDiskVersion(),
      });
      return;
    }
    restartFlowInFlight = true;
    try {
      if (!(await runRestartFlowOnce(info))) {
        restartFlowInFlight = false;
      }
    } catch (error) {
      restartFlowInFlight = false;
      throw error;
    }
  }

  /** 跑一条重启流程；返回 `true` = 已经排好重启（进程即将退出），`false` = 没走成。 */
  async function runRestartFlowOnce(
    info: RestartRequestInfo,
  ): Promise<boolean> {
    const targetVersion = info.targetVersion ?? onDiskVersion();
    if (!info.force) {
      // 先排空写队列：尽量别和自检里的迁移抢 SQLite 写锁（busy_timeout 兜底）
      await runtime.flush();
      const preflight = runRestartPreflight({
        execPath: process.execPath,
        args: process.argv.slice(1),
      });
      if (!preflight.ok) {
        const reason = preflight.reason ?? "自检未通过";
        log.error("restart aborted: startup check failed", {
          targetVersion,
          reason,
          requestedBy: info.requestedBy,
        });
        const restore = restoreDistFromBackup();
        // 这两份「别重试同一个坏版本」的记忆**只作用于自动重试**：
        // `failedVersions` 供卡片/诊断显示，`deployWatcher.blockVersion` 让部署监测不再反复试。
        // **手动重试（含失败卡上的「重新检查并重启」）不查它们** —— 人在看着结果点，
        // 想试几次试几次（用户明确要求；`restartCard` 的文案也这么写）。
        failedVersions.markFailed(
          targetVersion,
          reason,
          info.reason ?? "manual",
        );
        deployWatcher.blockVersion(targetVersion, reason);
        await notifyPreflightFailed(
          runtime,
          info,
          reason,
          restore,
          preflight.summary,
        );
        return false;
      }
      // 自检通过：这个构建没问题，清掉旧的失败记录
      failedVersions.forget(targetVersion);
    } else {
      log.warn("restart forced: preflight skipped", { targetVersion });
    }

    const respawn = spawnRespawnHelper({
      pid: process.pid,
      execPath: process.execPath,
      args: process.argv.slice(1),
    });
    if (!respawn.ok) {
      // 助手没拉起来 = 这次重启**没有发生**（旧进程还在跑）：说清原因、别让部署监测
      // 再赌同一个版本，然后如实回报「没走成」（闸门放开，手动重试不受影响）。
      const detail = `重启助手启动失败：${respawn.detail}`;
      log.error("restart aborted: respawn helper not started", {
        requestedBy: info.requestedBy,
        reason: info.reason ?? "manual",
        detail,
      });
      deployWatcher.blockVersion(targetVersion, detail);
      await announceRestartAbort(info, detail);
      return false;
    }
    // 助手已经起来了 = 这次重启**已经安排上**：回写部署监测，同一个目标版本别再排第二轮
    // （手动 `/restart` 也走这里 —— 真机报过「手动重启后又自己重启一次」）。
    deployWatcher.markScheduled(targetVersion);
    writeRestartNotice({
      userId: info.requestedBy,
      requestedAt: new Date().toISOString(),
      // **重启前的运行版本**（不是磁盘版本）：部署重启时磁盘已经是新版本了，
      // 用 `appVersion()` 会让回执写成「vX → vX」，看不出到底换了什么。
      version: runningVersionOf(),
      mode: "respawn",
      reason: info.reason ?? "manual",
      ...(info.targetVersion !== undefined
        ? { targetVersion: info.targetVersion }
        : {}),
    });
    log.warn("restart requested: respawn helper armed", {
      requestedBy: info.requestedBy,
      reason: info.reason ?? "manual",
      delayMs: RESTART_EXIT_DELAY_MS,
    });
    setTimeout(() => {
      if (respawn.failed()) {
        // 助手在启动阶段就报错 → 撤销退出：这次重启没有发生（旧进程还在跑）。
        // 别让部署监测再赌同一个版本，也必须告诉等这次重启的人。
        log.error("restart aborted: respawn helper errored before exit", {
          requestedBy: info.requestedBy,
          detail: respawn.detail,
        });
        deployWatcher.blockVersion(targetVersion, respawn.detail);
        restartFlowInFlight = false;
        void announceRestartAbort(info, respawn.detail);
        return;
      }
      void shutdown();
    }, RESTART_EXIT_DELAY_MS);
    return true;
  }

  /**
   * 「这次重启没走成」的通知：助手没起来 / 起来后立刻报错 → **旧进程没有退出**。
   *
   * 不告诉一声的话，发起人只会以为「已经重启了」（命令行回执早发出去了），
   * 自动部署那条尤其糟：`requestedBy` 是 `deploy-watcher` 占位符（不是真实用户），
   * 私信过去没人收得到 —— 所以 `reason=deploy` 时改发全部全局超管。
   */
  async function announceRestartAbort(
    info: RestartRequestInfo,
    detail: string,
  ): Promise<void> {
    if (info.reason !== "deploy") {
      await notifyRestartAborted(runtime, info.requestedBy, detail);
      return;
    }
    const targetVersion = info.targetVersion ?? onDiskVersion();
    const card = renderCard({
      title: "自动重启没成功",
      lines: [
        `**新版本**：v${targetVersion}（服务器上已就绪）`,
        "**自动重启失败了**：机器人仍在运行旧版本，这个版本**不会再自动重试**。",
        `**原因**：${detail.length > 0 ? detail : "未知（详见启动日志）"}`,
        "",
        "可以在服务器上手动重启，或检查启动日志 / `data/restart-failed.json`。",
      ],
      rows: [
        [
          {
            id: "proc",
            label: "看看进程状态",
            callbackData: encodeCallback("status", "proc"),
          },
        ],
      ],
    });
    await deliverCard(
      runtime,
      runtime.permissions.listSuperAdmins(),
      card,
      "restart-aborted notice not delivered",
    );
  }

  return { restart, stop };
}

/**
 * 自检不过时的「重启已取消」卡：机器人**没有退出**，坏构建已换回上一版，
 * 卡上给四个出口 + `data/startup-check.json` 的原文（内联一段，「自检结果」按钮给全文）。
 *
 * 卡片本身在 `restartNotice.ts`（纯函数，可单测）；这里只负责发给谁、投递失败只记日志。
 */
async function notifyPreflightFailed(
  runtime: Runtime,
  info: RestartRequestInfo,
  reason: string,
  restore: { ok: boolean; detail: string },
  summary?: Record<string, unknown>,
): Promise<void> {
  const card = preflightFailedCard({
    targetVersion: info.targetVersion ?? onDiskVersion(),
    reason,
    restore,
    ...(summary !== undefined ? { summary } : {}),
  });
  // 自动重启（部署监测）发给全部全局超管；手动重启发给发起人
  const recipients =
    info.reason === "deploy"
      ? runtime.permissions.listSuperAdmins()
      : [info.requestedBy];
  await deliverCard(
    runtime,
    recipients,
    card,
    "restart abort notice not delivered",
  );
}

/**
 * 「重启已取消」的私信：助手没起来 → 旧进程**没有退出**，必须告诉发起人别以为已经重启了。
 */
async function notifyRestartAborted(
  runtime: Runtime,
  userId: string,
  detail: string,
): Promise<void> {
  const card = renderCard({
    title: "重启已取消",
    lines: [
      "重启助手没能启动，**机器人仍在运行**（这次没有重启）。",
      `**原因**：${detail.length > 0 ? detail : "未知（详见启动日志）"}`,
      "",
      "可以稍后再试一次「确认重启」；如果一直这样，建议改用 docker compose / systemd / pm2 之类的守护方式。",
    ],
    rows: [
      [
        {
          id: "proc",
          label: "看看进程状态",
          callbackData: encodeCallback("status", "proc"),
        },
      ],
    ],
  });
  await deliverCard(
    runtime,
    [userId],
    card,
    "restart-aborted notice not delivered",
  );
}
