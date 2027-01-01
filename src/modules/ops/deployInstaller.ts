import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

import { formatError } from "../../bot/commandKit.js";
import { verifyBuildInfo } from "../../kernel/buildInfo.js";
import { getLogger } from "../../kernel/logger.js";
import { valueOf, type Provider } from "../../kernel/provider.js";
import { newVersionNotice } from "./deployNotices.js";
import { DeployReporter } from "./deployReporter.js";
import {
  DEPLOY_RECEIPT_FILE,
  DEPLOY_STATE_FILE,
  readDeployState,
  writeDeployState,
  writeReceipt,
} from "./deployState.js";
import type {
  DeployControl,
  DeployPending,
  DeployState,
  InstallerControl,
  InstallNotice,
  InstallResult,
  RollbackTarget,
} from "./deployTypes.js";
import { removeSyncStateFiles } from "./distSnapshot.js";
import {
  PACKAGE_UNPACK_DIR,
  sha256OfFile,
} from "./packageExtract.js";
import {
  archiveBundle,
  findArchivedBundle,
  INCOMING_DIR,
  listPending,
  PACKAGE_ARCHIVE_DIR,
  readPackageMeta,
  renameAsEvidence,
  safeSegment,
  trimArchive,
  trimIncoming,
} from "./packageInbox.js";
import { planRollback, restoreApplied, type RollbackDirs } from "./packageRollback.js";
import { swapTargets } from "./packageSwap.js";
import { releaseNoteLines } from "./releaseNotes.js";
import {
  verifyPackage,
  type PackageFailure,
  type PackageJob,
} from "./packageVerify.js";

// 对外入口保持在本文件：模块外（`main.ts` / 管理 API / 测试）只从这里引用
export { readDeployState } from "./deployState.js";
export type {
  InstallerControl,
  InstallNotice,
  InstallResult,
  RollbackTarget,
} from "./deployTypes.js";
export { extractTarGz, PACKAGE_UNPACK_DIR } from "./packageExtract.js";
export { PACKAGE_ARCHIVE_DIR, trimArchive, trimIncoming } from "./packageInbox.js";

const log = getLogger("deploy-installer");

export interface DeployInstallerOptions {
  /** CD 投递箱；缺省 `incoming`。 */
  incomingDir?: string;
  /** 归档目录；缺省 `data/packages`。 */
  archiveDir?: string;
  /** 解包目录；缺省 `data/incoming`。 */
  workDir?: string;
  /** 状态文件；缺省 `data/deploy-state.json`。 */
  stateFile?: string;
  /** 回执文件；缺省 `data/deploy-receipt.json`。 */
  installerReceiptFile?: string;
  /**
   * **应用根目录（替换面相对它解析）—— 必填，没有缺省。**
   *
   * ⚠️ 真机事故（2026-10-12，0.30.0 发布）：这里原本是可选、缺省「状态文件的上一级」，
   * 而 `stateFile` 缺省是 `data/deploy-state.json` ⇒ 生产装配忘了传时 `root` 变成 **`data`**，
   * 于是整目录替换做在 `data/dist`、`data/web/dist`、`data/scripts` 上，**live 产物一个字节没动**，
   * 却照样写 `applied=0.30.0` + 回执 + 「deployment applied」日志（三道自检都读到旧 dist，
   * 全都「通过」——直到 `/status proc` 里「运行 0.29.1 vs 记账 0.30.0」露馅）。
   * 改成必填：**谁都得显式说清「要替换的是哪个根」**（生产是 `process.cwd()`，
   * 单测是临时目录），tsc 会替我们守住这件事。
   */
  deployRoot: string;
  /** 交接给既有重启用例（`src/modules/ops/restart.ts` 的 `RestartHook`）。 */
  restart: (info: { requestedBy: string; reason: "deploy"; targetVersion: string }) => boolean;
  /** 私信投递（半传 / 自证失败 / 替换失败都私信超管）。 */
  notify: (userId: string, card: InstallNotice) => Promise<void>;
  /** 收件人（全部全局超管）。 */
  recipients: () => readonly string[];
  /**
   * 宽限期（毫秒）：包**校验通过**后先提醒超管，等这么久再自动应用 + 重启。
   *
   * - **不传 = 没有宽限期**（校验通过就直接应用）：单测与嵌入式用法走这条，行为与
   *   「到了就应用」的老实现一致；
   * - 传 `0` = 「先提醒、当轮就应用」（与逐文件模式的 `DEPLOY_RESTART_DELAY_MINUTES=0` 一致）；
   * - 生产装配（`main.ts`）传 `deployRestartDelayMinutes`，默认 10 分钟。
   *
   * 热配置：用的时候取当前值（`/config` 改完立即生效）。
   */
  graceMs?: Provider<number>;
  /**
   * 到点要不要自己动手应用 + 重启（`AUTO_RESTART_ON_DEPLOY`）；缺省 `true`。
   *
   * 关着时**照样提醒**，只是到点不动手：包一直留在 `incoming/` 里等着（已校验通过、不用重新上传），
   * 用户打开开关后，下一轮扫描按原计划应用 —— 与逐文件模式同一套语义。
   */
  autoApply?: Provider<boolean>;
  /** 当前运行版本（卡片与 `pending()` 里的「当前运行」）；缺省空串。 */
  runningVersion?: () => string;
  /** 时钟（回执与 `*.failed-<ts>` 的时间戳）；缺省 `Date.now`。 */
  clock?: () => number;
  /** 回执里写的发起人；缺省 `deploy-installer`。 */
  actor?: string;
}

/** 校验通过的包：产物已经解在 `unpackDir` 里，随时可以替换。 */
interface PreparedPackage extends PackageJob {
  unpackDir: string;
}

/** 等宽限期中的投递。 */
interface WaitingPackage {
  prepared: PreparedPackage;
  detectedAt: string;
  deadlineAt: string;
}

/**
 * 机器人自解产物包（ADR-0065 第 2、3 条）。
 *
 * 流程（**每一步失败都不动现役 `dist/`**）：
 * 1. 扫 `incoming/deploy-*.json`（**最后落地的那个标记文件**，见 ADR-0057 的同构做法）；
 * 2. **sha256 校验 `.tgz`**（不符 = 半传：忽略 + 私信，**同一份失败的包不反复重试刷屏**）；
 * 3. 解到 `data/incoming/<版本>/`；
 * 4. 用 `distFingerprint()` 与包内 `build-info.json` **自证**（对不上 = 半传 / 混装 / 坏包）；
 * 5. **先提醒超管**（「发现新版本 + 计划何时自动应用」，见 `graceMs`）——这一步是 ADR-0065
 *    后续修正：与逐文件模式（`DeployWatcher`）对齐，**不再「到了就应用」**；
 * 6. 宽限期到点（且 `AUTO_RESTART_ON_DEPLOY` 开着）→ **整目录替换** `dist` / `web/dist` /
 *    `scripts`（替换前旧目录改名 `.prev`；失败逐个还原）；
 * 7. 交给既有重启用例（`RestartHook.request(reason="deploy")`）；
 * 8. 成功：写回执 + `data/deploy-state.json`（含 `previous*`，供回滚）+ 归档到
 *    `data/packages/`（只留最近 3 个）+ 删掉 `incoming/` 里这份包 + 清干净 `.prev`。
 *
 * 宽限期里「取消」= **放弃这份投递**：产物一个字节都不动，两个文件改名 `*.cancelled-<ts>`
 * 留证（所以既不会自己生效，也不会在下次重启进程后又冒出来）。
 *
 * **回滚** = 重新应用 `data/packages/` 里的上一个包（同一安装器、同一套指纹自证），
 * 不需要 tar/gzip 的写侧能力（只用只读解析）。
 */
export class DeployInstaller implements DeployControl, InstallerControl {
  private readonly incomingDir: string;
  /** 归档与解包目录（`RollbackDirs`）。 */
  private readonly dirs: RollbackDirs;
  private readonly stateFile: string;
  private readonly receiptFile: string;
  private readonly root: string;
  private readonly restart: DeployInstallerOptions["restart"];
  private readonly reporter: DeployReporter;
  private readonly clock: () => number;
  private readonly actor: string;
  private readonly graceMs: Provider<number> | undefined;
  private readonly autoApply: Provider<boolean>;
  private readonly runningVersion: () => string;
  /** 已校验通过、正在等宽限期的投递；`undefined` = 没有等待中的应用。 */
  private waiting: WaitingPackage | undefined;

  public constructor(options: DeployInstallerOptions) {
    this.stateFile = options.stateFile ?? DEPLOY_STATE_FILE;
    // 必填（见 `DeployInstallerOptions.deployRoot` 的事故说明）：不再从 `stateFile` 猜。
    this.root = options.deployRoot;
    this.incomingDir = options.incomingDir ?? INCOMING_DIR;
    this.dirs = {
      archiveDir: options.archiveDir ?? PACKAGE_ARCHIVE_DIR,
      workDir: options.workDir ?? PACKAGE_UNPACK_DIR,
    };
    this.receiptFile = options.installerReceiptFile ?? DEPLOY_RECEIPT_FILE;
    this.restart = options.restart;
    this.clock = options.clock ?? Date.now;
    this.actor = options.actor ?? "deploy-installer";
    this.graceMs = options.graceMs;
    this.autoApply = options.autoApply ?? (() => true);
    this.runningVersion = options.runningVersion ?? (() => "");
    this.reporter = new DeployReporter({
      notify: options.notify,
      recipients: options.recipients,
      receiptFile: this.receiptFile,
      clock: this.clock,
      actor: this.actor,
    });
  }

  /** 当前状态（`applied*` / `previous*`）；没有状态文件时 `undefined`。 */
  public state(): DeployState | undefined {
    return readDeployState(this.stateFile);
  }

  /** 当前生效的版本（命令层 / 后台展示用）。 */
  public appliedVersion(): string {
    return this.state()?.appliedVersion ?? "";
  }

  /** 可回滚的目标（上一个包）；没得回滚时 `undefined`。 */
  public rollbackTarget(): RollbackTarget | undefined {
    const state = this.state();
    if (!state || state.previousVersion.length === 0) {
      return undefined;
    }
    const archive = findArchivedBundle(this.dirs.archiveDir, state.previousVersion);
    if (!archive) {
      return undefined;
    }
    return {
      version: state.previousVersion,
      currentVersion: state.appliedVersion || state.previousVersion,
      sha256: state.previousSha,
    };
  }

  /**
   * 扫一轮投递箱（由统一扫描周期 `TickScheduler` 驱动，与部署监测同一条节拍）。
   *
   * 两条路径：
   * - 上一轮已经**校验通过并提醒过**的投递（等宽限期）→ 到点（且 `AUTO_RESTART_ON_DEPLOY`
   *   开着）才应用；关着就一直等（用户打开开关后，下一轮按原计划继续）；
   * - 否则扫 `incoming/`：校验通过的那份**先提醒**，校验不过的照旧拒绝 + 改名留证。
   *
   * 一次只处理**一个**包：宽限期一过替换 `dist/`，本进程即将被重启，继续处理下一个没有意义
   * （新进程起来后会接着扫）。
   */
  public async runOnce(): Promise<InstallResult | undefined> {
    if (this.waiting) {
      return this.applyWhenDue(this.waiting);
    }
    for (const { jsonPath } of listPending(this.incomingDir)) {
      const meta = readPackageMeta(jsonPath);
      if (!meta) {
        await this.reporter.rejectMarker(jsonPath);
        continue;
      }
      const archive = join(this.incomingDir, `deploy-${meta.version}.tgz`);
      if (!existsSync(archive)) {
        // 只有「传完了」标记、包本身还没落地：**留着等下一轮**（半传的正常中间态，不刷屏）
        log.warn("deploy package marker without archive, waiting", {
          version: meta.version,
          archive,
        });
        continue;
      }
      return this.accept({
        archive,
        meta,
        rolledBack: false,
        removeFiles: [archive, jsonPath],
      });
    }
    return undefined;
  }

  /** 待应用的投递（供卡片按钮、管理 API 的「状态」页）。 */
  public pending(): DeployPending | undefined {
    const waiting = this.waiting;
    if (!waiting) {
      return undefined;
    }
    return {
      targetVersion: waiting.prepared.meta.version,
      currentVersion: this.runningVersion(),
      detectedAt: waiting.detectedAt,
      deadlineAt: waiting.deadlineAt,
      mode: "package",
    };
  }

  /**
   * 取消这次自动应用（卡片按钮与后台）。
   *
   * **语义 = 放弃这份投递**：产物一个字节都不动，`incoming/` 里那两个文件改名
   * `*.cancelled-<ts>` 留证 —— 所以它不会「下次重启进程后又自己冒出来应用」，想上线就重新发布一次
   * （或按 OPERATIONS.md 手工把改名后的包放回去再写一份标记）。
   */
  public cancel(): boolean {
    const dropped = this.dropWaiting();
    if (!dropped) {
      return false;
    }
    log.info("deploy package auto-apply cancelled", { version: dropped.meta.version });
    return true;
  }

  /**
   * 立即应用并重启（不等宽限期）。
   *
   * 时序与部署监测一致：替换产物与受理重启用例都是**同步**的（只有写回执是 async），
   * 所以调用方渲染「正在重启」卡片时，重启已经安排上了。
   */
  public restartNow(): boolean {
    const waiting = this.waiting;
    if (!waiting) {
      return false;
    }
    this.waiting = undefined;
    void this.commit(waiting.prepared).catch((error: unknown) => {
      log.error("deploy package apply failed after manual trigger", {
        version: waiting.prepared.meta.version,
        error: formatError(error),
      });
    });
    return true;
  }

  /**
   * 回滚：重新应用归档里的上一个包（同一安装器、同一套指纹自证）。
   *
   * `data/packages/` 里的包是**已经应用成功过**的那份，所以不再做 sha256 校验
   * （那是防「FTP 半传」的判据，归档是本地产物）；指纹自证照做 —— 那是防「包坏了 / 混装」。
   */
  public async rollback(): Promise<InstallResult> {
    // 回滚是「明确不要这次投递」：把等宽限期的那个包一并放弃（改名留证）——
    // 否则宽限期一到，它会把刚回滚下去的版本又顶上来。
    const dropped = this.dropWaiting();
    if (dropped) {
      log.warn("pending deploy package dropped by rollback", {
        version: dropped.meta.version,
      });
    }
    const job = planRollback(this.state(), this.dirs);
    if ("code" in job) {
      return job;
    }
    const prepared = await this.prepare(job);
    return "code" in prepared ? prepared : this.commit(prepared);
  }

  // ------------------------------------------------------------------ 投递与宽限期

  /** 等宽限期的投递：到点（且开着自动应用）才动手。 */
  private async applyWhenDue(waiting: WaitingPackage): Promise<InstallResult | undefined> {
    // `AUTO_RESTART_ON_DEPLOY` 关着时**不应用、也不清状态**：用户之后把开关打开，
    // 下一轮扫描就按原计划继续（与逐文件模式同一套语义）。
    if (!valueOf(this.autoApply) || this.clock() < Date.parse(waiting.deadlineAt)) {
      return undefined;
    }
    this.waiting = undefined;
    return this.commit(waiting.prepared);
  }

  /** 新投递：校验 → 提醒并开始计时；没配宽限期（或为 0）时当轮应用。 */
  private async accept(job: PackageJob): Promise<InstallResult | undefined> {
    const prepared = await this.prepare(job);
    if ("code" in prepared) {
      return prepared;
    }
    if (this.graceMs === undefined) {
      return this.commit(prepared);
    }
    const version = job.meta.version;
    const grace = Math.max(0, valueOf(this.graceMs));
    const now = this.clock();
    const deadlineAt = new Date(now + grace).toISOString();
    this.waiting = { prepared, detectedAt: new Date(now).toISOString(), deadlineAt };
    log.info("deploy package ready, waiting for the grace period", {
      version,
      graceMinutes: Math.round(grace / 60_000),
      deadlineAt,
      autoApply: valueOf(this.autoApply),
      // 与部署监测一样带上 pid：区分「同一进程重复提醒」与「两个进程各提醒一次」。
      pid: process.pid,
    });
    await this.reporter.broadcast(
      newVersionNotice(version, {
        deadlineAt,
        autoApply: valueOf(this.autoApply),
        currentVersion: this.runningVersion(),
        sha256: job.meta.sha256,
        releaseNotes: releaseNoteLines(prepared.unpackDir, version, this.runningVersion()),
      }),
    );
    // 宽限期 0 且开着自动应用 → 这一轮就动手（与逐文件模式 `deployRestartDelayMinutes=0` 一致）
    if (grace <= 0 && valueOf(this.autoApply)) {
      this.waiting = undefined;
      return this.commit(prepared);
    }
    return undefined;
  }

  /** 放弃等待中的投递：两个文件都改名 `*.cancelled-<ts>` 留证。 */
  private dropWaiting(): PreparedPackage | undefined {
    const prepared = this.waiting?.prepared;
    if (!prepared) {
      return undefined;
    }
    this.waiting = undefined;
    const at = this.clock();
    for (const file of prepared.removeFiles) {
      const error = renameAsEvidence(file, "cancelled", at);
      if (error !== undefined) {
        log.warn("cancelled delivery rename skipped", { file, error });
      }
    }
    return prepared;
  }

  // ------------------------------------------------------------------ 校验与应用

  /** 校验并解包；失败时已经私信 + 留证 + 写回执，直接返回结果。 */
  private async prepare(job: PackageJob): Promise<PreparedPackage | InstallResult> {
    const unpackDir = join(this.dirs.workDir, safeSegment(job.meta.version));
    const failure = verifyPackage(job, unpackDir);
    return failure ? this.reporter.fail(job, failure) : { ...job, unpackDir };
  }

  /** 替换产物 + 交接重启 + 归档 / 状态 / 回执（**只对已经校验通过的包调用**）。 */
  private async commit(prepared: PreparedPackage): Promise<InstallResult> {
    const previous = this.state();
    this.warnIfRepacked(prepared);
    // ⚠️ `activate()` 之前不能有 `await`：`restartNow()` 返回时重启必须已经安排上
    const failure = this.activate(prepared, previous);
    return failure ? this.reporter.fail(prepared, failure) : this.finish(prepared, previous);
  }

  /** 替换现役产物并交接重启；失败时现役产物保持（或已还原成）上一个包。 */
  private activate(
    { meta, unpackDir }: PreparedPackage,
    previous: DeployState | undefined,
  ): PackageFailure | undefined {
    // `swapTargets` 内部自己回退，所以这里**不**再叠一层「从上一个包整树还原」——
    // 那会在同一个失败面上再失败一次，把 `.restore-*` 残骸留在 workDir 里。
    try {
      swapTargets(this.root, unpackDir);
    } catch (error) {
      return {
        code: "replace_failed",
        message: `替换运行目录失败（已整体回退，运行文件未变更）：${formatError(error)}`,
      };
    }

    // **对着现役产物再自证一次**（不是对着解包目录，ADR-0073）：挡「换到了别的地方 / 只换了一半 /
    // 换完被改过」—— 报成功之前必须先证明「现役产物 == 这份包」。
    const liveCheck = verifyBuildInfo(join(this.root, "dist"));
    if (!liveCheck.ok) {
      return {
        code: "replace_failed",
        message: `替换后的 dist 校验未通过（${liveCheck.detail}）：已恢复为上一个部署包，继续运行旧版本。`,
        restoredVersion: restoreApplied(this.root, previous, this.dirs),
      };
    }

    const accepted = this.restart({
      requestedBy: this.actor,
      reason: "deploy",
      targetVersion: meta.version,
    });
    if (!accepted) {
      return {
        code: "restart_rejected",
        message:
          "重启未被受理（重启功能不可用或重启助手启动失败）：已恢复为上一个部署包，继续运行旧版本。",
        restoredVersion: restoreApplied(this.root, previous, this.dirs),
      };
    }
    return undefined;
  }

  /** 成功收尾：归档 → 状态 → 清理投递箱 → 作废 FTP 同步状态 → 回执。 */
  private async finish(
    { archive, meta, rolledBack, removeFiles }: PreparedPackage,
    previous: DeployState | undefined,
  ): Promise<InstallResult> {
    const version = meta.version;
    const archived = archiveBundle(archive, meta, this.dirs.archiveDir);
    // `previous*` 一律记「这次换下去的那份」：正向部署与回滚都是同一个语义
    //（回滚之后再点一次回滚就回到原处，不需要额外状态）。
    writeDeployState(this.stateFile, {
      appliedVersion: version,
      appliedSha: meta.sha256,
      previousVersion: previous?.appliedVersion ?? "",
      previousSha: previous?.appliedSha ?? "",
    });
    for (const file of removeFiles) {
      rmSync(file, { force: true });
    }
    trimArchive(this.dirs.archiveDir);
    trimIncoming(this.incomingDir);
    // 自己动过 dist/ 了 → 主动作废 FTP 同步状态：下一轮 CD 必须全量（ADR-0065 第 5 条）
    const syncStateRemoved = removeSyncStateFiles(this.root);
    writeReceipt(this.receiptFile, {
      at: new Date(this.clock()).toISOString(),
      actor: this.actor,
      ok: true,
      code: "ok",
      version,
      message: rolledBack
        ? `已回滚到 v${version}（原 v${previous?.appliedVersion ?? "unknown"}）。`
        : `已应用 v${version}，交给重启流程加载。`,
      ...(rolledBack && previous ? { fromVersion: previous.appliedVersion } : {}),
    });
    log.warn(rolledBack ? "rollback applied" : "deployment applied", {
      version,
      from: previous?.appliedVersion ?? "",
      archive: archived,
      syncStateRemoved,
    });
    return {
      ok: true,
      version,
      code: "ok",
      message: rolledBack
        ? `已回滚到 v${version}（v${previous?.appliedVersion ?? "?"} → v${version}），重启后生效。`
        : `已应用 v${version}，重启后生效。`,
      ...(archived !== undefined ? { bundle: archived } : {}),
      ...(rolledBack ? { rolledBack: true } : {}),
    };
  }

  /**
   * 宽限期里 CD 可能把同一个包**重传**了一遍：替换用的是已经校验并解出来的产物，不受影响；
   * 只是归档到 `data/packages/` 的会是磁盘上现在那份字节，所以留一条日志。
   */
  private warnIfRepacked({ archive, meta, rolledBack }: PreparedPackage): void {
    if (rolledBack || meta.sha256.length === 0) {
      return;
    }
    const current = sha256OfFile(archive);
    if (current !== undefined && current !== meta.sha256.trim().toLowerCase()) {
      log.warn("deploy package changed during the grace period, archiving on-disk bytes", {
        version: meta.version,
        verified: meta.sha256.slice(0, 12),
        onDisk: current.slice(0, 12),
      });
    }
  }
}
