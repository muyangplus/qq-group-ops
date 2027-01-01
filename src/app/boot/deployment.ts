import type { Runtime } from "../runtimeTypes.js";
import { renderCard, type CardButton } from "../../bot/cardTemplate.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { DeployWatcher } from "../../modules/ops/deployWatcher.js";
import {
  DeployInstaller,
  type InstallNotice,
} from "../../modules/ops/deployInstaller.js";
import { ReleasePuller } from "../../modules/ops/releasePuller.js";
import {
  distFingerprint,
  onDiskVersion,
  runningVersionOf,
} from "../../kernel/buildInfo.js";
import { encodeCallback } from "../../bot/callbackData.js";
import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";

const log = getLogger("release-puller");

/** 部署相关：逐文件监测、包安装器，以及把包下载到投递箱的那一个。 */
export interface Deployment {
  watcher: DeployWatcher;
  installer: DeployInstaller;
  puller: ReleasePuller;
}

/**
 * 构造部署监测与包安装器。
 *
 * 它们要先于运行时存在（运行时需要它们的控制面），所以拿的是**取值函数**：
 * 真正执行都在启动之后，那时运行时已经就绪。
 */
export function createDeployment(
  runtime: () => Runtime,
  bootFingerprint: string | undefined,
): Deployment {
  /**
   * 部署监测（P0）：检测到「磁盘版本 ≠ 运行版本」并稳定若干轮后，
   * 通知全部全局超管并计划自动重启。这里的闭包引用后面才创建的 `runtime`，
   * 但真正执行都在启动之后，所以是安全的。
   */
  const deployWatcher = new DeployWatcher({
    // 热配置（/config）：这三项都在用的时候取当前值
    enabled: () => runtime().platform.get("autoRestartOnDeploy"),
    checkIntervalMs: () => runtime().platform.get("deployCheckIntervalMs"),
    delayMs: () => runtime().platform.get("deployRestartDelayMinutes") * 60_000,
    runningVersion: runningVersionOf,
    onDiskVersion,
    fingerprint: () => distFingerprint(),
    ...(bootFingerprint !== undefined ? { bootFingerprint } : {}),
    recipients: () => runtime().permissions.listSuperAdmins(),
    notify: async (userId, card) => {
      await runtime().notifications.sendPrivateCard(userId, card);
    },
    requestRestart: (info) => runtime().restart.request(info),
  });
  /**
   * 包安装器（ADR-0065）：扫 `incoming/` 的 `deploy-*.tgz` + `deploy-*.json`，
   * sha256 校验 → 解包 → 指纹自证 → 整目录替换 → 交给既有重启用例。
   *
   * 与部署监测同一条节拍（`TickScheduler`，见下面的 `deploy-installer` 注册）；
   * 通知走「渲染成卡片」这一步放在 `main.ts`（服务层不依赖卡片模板）。
   */
  const deployInstaller = new DeployInstaller({
    // **替换面相对谁解析**：就是进程的工作目录（`dist/`、`web/dist/`、`scripts/` 都在这儿）。
    // ⚠️ 这一项必须显式给：0.30.0 发布时就是漏了它，缺省值把根算成了 `data/`，
    // 于是「替换产物」做在 `data/dist` 上、live 产物没动，却报「已应用」并写下记账
    // （真机现象：`/status proc` 里运行版本与部署记账不一致）。见 ADR-0073。
    deployRoot: process.cwd(),
    // 热配置：宽限期与「到点动不动手」都用的时候取当前值（`/config` 改完立即生效）。
    // 宽限期是 ADR-0065 的后续修正：包模式**不再「到了就应用」**，而是与逐文件模式一样
    // 「先提醒 → 等 `deployRestartDelayMinutes` → 再替换产物并重启」（可取消 / 可立即应用）。
    graceMs: () => runtime().platform.get("deployRestartDelayMinutes") * 60_000,
    autoApply: () => runtime().platform.get("autoRestartOnDeploy"),
    runningVersion: runningVersionOf,
    restart: (info) => runtime().restart.request(info),
    notify: async (userId, notice) => {
      await runtime().notifications.sendPrivateCard(
        userId,
        deployNoticeCard(notice),
      );
    },
    recipients: () => runtime().permissions.listSuperAdmins(),
  });
  const releasePuller = new ReleasePuller({
    runningVersion: runningVersionOf,
    pendingVersion: () => deployInstaller.pending()?.targetVersion,
    mirror: () => runtime().platform.get("downloadMirror"),
    // 和设置页、字体下载用同一份：各建一份的话，这边取到新清单，设置页列的镜像还是旧的
    lineLists: {
      current: () => runtime().lineLists.current(),
      refresh: () => runtime().lineLists.refresh(),
    },
    notify: async (notice) => {
      for (const userId of runtime().permissions.listSuperAdmins()) {
        try {
          await runtime().notifications.sendPrivateCard(userId, deployNoticeCard(notice));
        } catch (error) {
          log.warn("release notice not delivered", { userId, error: formatError(error) });
        }
      }
    },
  });
  return { watcher: deployWatcher, installer: deployInstaller, puller: releasePuller };
}

/**
 * 把安装器的通知内容渲染成卡片（服务层不依赖卡片模板，`main.ts` 做这一步）。
 *
 * 「半传 / 自证不过」这类是**坏消息**，正文里把「被拒绝、运行中的机器人不受影响」
 * 写清楚，免得超管以为已经上线了。
 */
export function deployNoticeCard(notice: InstallNotice): RichMessage {
  // 「发现新版本」多一行按钮：与逐文件模式**共用同一对回调**（`cb:deploy:cancel` /
  // `cb:deploy:now`），由 `combineDeployControls` 路由到真正有等待项的那个控制面。
  const rows: CardButton[][] =
    notice.kind === "new-version"
      ? [
          [
            {
              id: "cancel",
              label: "取消自动应用",
              callbackData: encodeCallback("deploy", "cancel"),
            },
            {
              id: "now",
              label: "立即应用",
              callbackData: encodeCallback("deploy", "now"),
            },
          ],
        ]
      : [];
  rows.push([
    {
      id: "proc",
      label: "查看进程状态",
      callbackData: encodeCallback("status", "proc"),
    },
  ]);
  return renderCard({
    title: notice.title,
    lines: notice.lines,
    rows,
  });
}
