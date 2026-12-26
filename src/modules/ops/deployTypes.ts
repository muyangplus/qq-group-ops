/**
 * 部署域的共享类型：两条「新版本」来源（逐文件 `deployWatcher.ts` / 产物包 `deployInstaller.ts`）、
 * 指令层与后台「状态」页都只依赖这里的窄接口。本文件不含逻辑。
 */

export interface DeployPending {
  /** 磁盘上的新版本（部署目标）。 */
  targetVersion: string;
  /** 当前进程正在运行的版本。 */
  currentVersion: string;
  /** 通过稳定窗口、开始计时的时刻（ISO）。 */
  detectedAt: string;
  /** 计划自动重启的时刻（ISO）。 */
  deadlineAt: string;
  /**
   * 这份「新版本」是什么形态：`files` = 产物已经在磁盘上（逐文件上传，重启即生效）；
   * `package` = 产物包已校验就绪、正在等宽限期（包模式，重启前还要先替换产物）。
   *
   * 卡片文案据此区分「立即重启」与「立即应用并重启」；缺省按 `files` 处理。
   */
  mode?: "files" | "package" | undefined;
}

/** 命令层用得到的控制面（`/`按钮 取消 / 立即重启）。 */
export interface DeployControl {
  pending(): DeployPending | undefined;
  /** 取消本次自动重启（同一目标版本不再提醒）。 */
  cancel(): boolean;
  /** 立即重启（不等宽限期）。 */
  restartNow(): boolean;
}

/** CD 第二段落地的「传完了」标记（ADR-0065 与 ADR-0057 同构）。 */
export interface DeployPackage {
  version: string;
  /** 构建来源 commit。 */
  commit: string;
  /** `.tgz` 的 sha256（防半传）。 */
  sha256: string;
  /** 构建期算好的 `dist/` 指纹（与包内 `build-info.json` 一致）。 */
  distFingerprint: string;
  /** 构建时刻（ISO）。 */
  builtAt: string;
}

/** `data/deploy-state.json`：当前生效的版本 + 上一个版本（回滚目标）。 */
export interface DeployState {
  appliedVersion: string;
  appliedSha: string;
  previousVersion: string;
  previousSha: string;
}

/** 回滚目标（`/status proc` 卡片与后台「状态」页显示）。 */
export interface RollbackTarget {
  /** 要回滚到的版本（`deploy-state.json` 的 `previousVersion`）。 */
  version: string;
  /** 当前运行 / 生效的版本。 */
  currentVersion: string;
  /** 上一个包的 sha256（回执与审计里的凭证）。 */
  sha256: string;
}

/** 失败原因（回执与私信都用它区分「怎么失败的」）。 */
export type InstallErrorCode =
  | "no_package"
  | "no_target"
  | "version_mismatch"
  | "sha_mismatch"
  | "unpack_failed"
  | "self_check_failed"
  | "replace_failed"
  | "restart_rejected"
  | "read_failed";

export interface InstallResult {
  ok: boolean;
  /** 这次动作的目标版本。 */
  version: string;
  code: InstallErrorCode | "ok";
  /** 人话说明（回执 / 私信 / HTTP 回执都用它）。 */
  message: string;
  /** 归档后的包路径（成功时）。 */
  bundle?: string | undefined;
  /** 这次安装是不是一次「回滚」（`vX → vY` 里的方向）。 */
  rolledBack?: boolean | undefined;
  /** 失败且**已经自动还原上一个包**时带上（`replace_failed` 的回执用）。 */
  restoredVersion?: string | undefined;
}

/**
 * 安装器的**控制面**（命令层与后台「状态」页只依赖这个窄接口）。
 *
 * 与 `DeployControl` 分开：那是「部署监测」（发现新版本 / 取消 / 立即重启），
 * 这是「安装器」（回滚到上一个包）。两者都是运维入口，但判据与状态完全不同。
 */
export interface InstallerControl {
  /** 回滚到上一个包（重新应用 `data/packages/` 里的那份）。 */
  rollback(): Promise<InstallResult>;
  /** 可回滚的目标；没得回滚时 `undefined`（界面据此隐藏按钮）。 */
  rollbackTarget(): RollbackTarget | undefined;
  /** 当前生效的版本（没接过状态文件时为空串）。 */
  appliedVersion(): string;
}

/** 「新版本已就绪，等宽限期」通知里给卡片用的附加信息（按钮由 `main.ts` 渲染）。 */
export interface InstallNoticePending {
  /** 计划自动应用 + 重启的时刻（ISO）。 */
  deadlineAt: string;
  /** 到点会不会自己动手（`AUTO_RESTART_ON_DEPLOY`）。 */
  autoApply: boolean;
  /** 当前运行版本。 */
  currentVersion: string;
  /** 产物包 sha256（卡片上只写前 12 位，运维对账用）。 */
  sha256: string;
  /** 更新内容（卡片正文行）；包里没有变更日志时为空。 */
  releaseNotes: readonly string[];
}

/**
 * 安装结果通知卡的最小内容（避免服务层依赖卡片模板；`main.ts` 负责渲染）。
 *
 * 类型上只要求标题 + 正文行，投递侧自己 `renderCard`。
 */
export interface InstallNotice {
  title: string;
  lines: string[];
  kind:
    | "half-transferred"
    | "self-check-failed"
    | "replace-failed"
    | "rollback"
    | "download-failed"
    | "new-version";
  version: string;
  /** 只有 `new-version` 带：卡片据此渲染「取消自动应用 / 立即应用并重启」两个按钮。 */
  pending?: InstallNoticePending | undefined;
}
