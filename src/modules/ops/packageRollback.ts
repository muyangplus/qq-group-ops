import { rmSync } from "node:fs";
import { join } from "node:path";

import { formatError } from "../../bot/commandKit.js";
import { getLogger } from "../../kernel/logger.js";
import type { DeployState, InstallResult } from "./deployTypes.js";
import { readArchivedBuildInfo, unpackInto } from "./packageExtract.js";
import { findArchivedBundle, PACKAGE_KEEP, safeSegment } from "./packageInbox.js";
import { swapTargets } from "./packageSwap.js";
import type { PackageJob } from "./packageVerify.js";

const log = getLogger("deploy-installer");

export interface RollbackDirs {
  /** 归档目录（`data/packages`）。 */
  archiveDir: string;
  /** 解包工作目录（`data/incoming`）。 */
  workDir: string;
}

/**
 * 回滚要重新应用的那份归档；没得回滚时返回失败结果。
 *
 * 归档里没有投递标记，所以 meta 从包内 `build-info.json` 与 `deploy-state.json` 拼出来。
 */
export function planRollback(
  state: DeployState | undefined,
  { archiveDir, workDir }: RollbackDirs,
): PackageJob | InstallResult {
  const version = state?.previousVersion ?? "";
  if (!state || version.length === 0) {
    return {
      ok: false,
      version: "",
      code: "no_target",
      message: "没有可回滚的上一个版本（data/deploy-state.json 里没有 previousVersion）。",
    };
  }
  const archive = findArchivedBundle(archiveDir, version);
  if (!archive) {
    return {
      ok: false,
      version,
      code: "no_package",
      message: `归档中未找到 v${version} 的包（data/packages/ 仅保留最近 ${PACKAGE_KEEP} 个）。`,
    };
  }
  const buildInfo = readArchivedBuildInfo(archive, join(workDir, `.probe-${process.pid}`));
  if (!buildInfo?.distFingerprint) {
    return {
      ok: false,
      version,
      code: "self_check_failed",
      message: `归档包 v${version} 无法读取 build-info.json 的 distFingerprint，拒绝回滚。`,
    };
  }
  return {
    archive,
    meta: {
      version,
      commit: buildInfo.commit,
      sha256: state.previousSha,
      distFingerprint: buildInfo.distFingerprint,
      builtAt: buildInfo.builtAt,
    },
    rolledBack: true,
    removeFiles: [],
  };
}

/**
 * 「装上了但没能重启」时，把现役产物还原成上一个成功应用过的包（**整树**）；返回还原到的版本。
 *
 * `swapTargets` 只能保证「替换过程本身原子」；一旦替换成功、重启又没被受理，
 * 现役 `dist/` 已经是新版本了，必须有一份可信的旧产物（归档）把它换回来。
 */
export function restoreApplied(
  root: string,
  state: DeployState | undefined,
  { archiveDir, workDir }: RollbackDirs,
): string | undefined {
  const version = state?.appliedVersion ?? "";
  const archive = findArchivedBundle(archiveDir, version);
  if (!archive) {
    return undefined;
  }
  const unpackDir = join(workDir, `.restore-${safeSegment(version)}`);
  try {
    unpackInto(archive, unpackDir);
    swapTargets(root, unpackDir);
    log.warn("previous package restored in place", { version });
    return version;
  } catch (error) {
    log.error("restore previous package failed", { version, error: formatError(error) });
    return undefined;
  } finally {
    rmSync(unpackDir, { recursive: true, force: true });
  }
}
