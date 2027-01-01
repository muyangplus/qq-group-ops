import { rmSync } from "node:fs";
import { basename, join } from "node:path";

import { formatError } from "../../bot/commandKit.js";
import { readBuildInfo, verifyBuildInfo } from "../../kernel/buildInfo.js";
import type { DeployPackage, InstallErrorCode } from "./deployTypes.js";
import { sha256OfFile, unpackInto } from "./packageExtract.js";

/** 要处理的一份产物包（来自投递箱，或回滚时来自归档）。 */
export interface PackageJob {
  archive: string;
  meta: DeployPackage;
  rolledBack: boolean;
  /** 成功后才删除的投递箱文件（回滚时为空）。 */
  removeFiles: readonly string[];
}

export interface PackageFailure {
  code: InstallErrorCode;
  message: string;
  /** 替换之后才失败、且已经自动还原时：还原到的版本。 */
  restoredVersion?: string | undefined;
}

/**
 * 校验：sha256 → 解到 `unpackDir` → 指纹自证 —— **这一步一个字节都不动现役产物**。
 *
 * 与替换分开是因为 ADR-0065 的后续修正：校验通过之后要**先提醒、等宽限期**，到点才替换。
 * 通过返回 `undefined`。
 */
export function verifyPackage(
  job: PackageJob,
  unpackDir: string,
): PackageFailure | undefined {
  // sha256 只防 FTP 半传，所以只对投递箱里的包做；归档包是本地产物，靠指纹自证把关
  if (!job.rolledBack) {
    const failure = verifyChecksum(job);
    if (failure) {
      return failure;
    }
  }
  try {
    unpackInto(job.archive, unpackDir);
  } catch (error) {
    rmSync(unpackDir, { recursive: true, force: true });
    return { code: "unpack_failed", message: `解包失败：${formatError(error)}` };
  }
  return verifyContents(job.meta, join(unpackDir, "dist"));
}

function verifyChecksum({ archive, meta }: PackageJob): PackageFailure | undefined {
  const actual = sha256OfFile(archive);
  if (actual === undefined) {
    return { code: "read_failed", message: `无法读取 ${basename(archive)}` };
  }
  const expected = meta.sha256.trim().toLowerCase();
  if (expected.length > 0 && actual !== expected) {
    return {
      code: "sha_mismatch",
      message: `sha256 不符（上传可能不完整）：标记 ${expected}，实际 ${actual}`,
    };
  }
  return undefined;
}

/** 自证：版本号 + dist 指纹（与包内 `build-info.json`、投递标记三方对得上）。 */
function verifyContents(meta: DeployPackage, dist: string): PackageFailure | undefined {
  const buildInfo = readBuildInfo(dist);
  if (!buildInfo || buildInfo.version !== meta.version) {
    return {
      code: "version_mismatch",
      message: `包内 build-info.json 的版本是 ${buildInfo?.version ?? "（无法读取）"}，标记是 ${meta.version}`,
    };
  }
  const check = verifyBuildInfo(dist);
  if (!check.ok) {
    return { code: "self_check_failed", message: `dist 校验未通过：${check.detail}` };
  }
  if (meta.distFingerprint.length > 0 && buildInfo.distFingerprint !== meta.distFingerprint) {
    return {
      code: "self_check_failed",
      message: `包内指纹（${buildInfo.distFingerprint ?? "无"}）与投递标记（${meta.distFingerprint}）不一致`,
    };
  }
  return undefined;
}
