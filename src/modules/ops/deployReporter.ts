import { basename } from "node:path";

import { formatError } from "../../bot/commandKit.js";
import { getLogger } from "../../kernel/logger.js";
import { failureNotice } from "./deployNotices.js";
import { writeReceipt } from "./deployState.js";
import type {
  DeployPackage,
  InstallErrorCode,
  InstallNotice,
  InstallResult,
} from "./deployTypes.js";
import { renameAsEvidence } from "./packageInbox.js";
import type { PackageFailure, PackageJob } from "./packageVerify.js";

const log = getLogger("deploy-installer");

export interface DeployReporterOptions {
  notify: (userId: string, card: InstallNotice) => Promise<void>;
  recipients: () => readonly string[];
  receiptFile: string;
  clock: () => number;
  /** 回执里写的发起人。 */
  actor: string;
}

/**
 * 安装器对外的「说法」：私信超管、失败留证与回执。
 *
 * 失败收口都在这里，保证**每一种失败都留下同样的证据**，且同一份坏包不反复刷屏。
 */
export class DeployReporter {
  /** 已经处理过的失败（私信 / 留证改名各一个键）。 */
  private readonly reported = new Set<string>();

  public constructor(private readonly options: DeployReporterOptions) {}

  /** 坏标记（JSON 坏了 / 缺 version·sha256）：私信一次 + 改名留证，**不静默**。 */
  public async rejectMarker(jsonPath: string): Promise<void> {
    const name = basename(jsonPath);
    await this.reportFailure(
      "read_failed",
      { version: name, commit: "", sha256: "unknown", distFingerprint: "", builtAt: "" },
      `${name} 无法读取（JSON 无效或缺少 version / sha256）`,
    );
    if (!this.firstTime(`marker:${jsonPath}`)) {
      return;
    }
    const error = renameAsEvidence(jsonPath, "failed", this.options.clock());
    log.warn(error === undefined ? "deploy marker rejected" : "deploy marker rename failed", {
      jsonPath,
      ...(error !== undefined ? { error } : {}),
    });
  }

  /** 失败收口：私信（去重）+ 坏包改名留证（归档包不动）+ 写回执。 */
  public async fail(job: PackageJob, failure: PackageFailure): Promise<InstallResult> {
    const { archive, meta, rolledBack } = job;
    const { code, message, restoredVersion } = failure;
    await this.reportFailure(code, meta, message);
    if (!rolledBack && this.firstTime(`failed:${failureKey(code, meta)}`)) {
      const error = renameAsEvidence(archive, "failed", this.options.clock());
      if (error !== undefined) {
        log.warn("failed package rename skipped", { archive, error });
      }
    }
    writeReceipt(this.options.receiptFile, {
      at: new Date(this.options.clock()).toISOString(),
      actor: this.options.actor,
      ok: false,
      code,
      version: meta.version,
      message,
    });
    return {
      ok: false,
      version: meta.version,
      code,
      message,
      ...(rolledBack ? { rolledBack: true } : {}),
      ...(restoredVersion !== undefined ? { restoredVersion } : {}),
    };
  }

  /** 失败私信：同一份包同一种原因只发一次。 */
  private async reportFailure(
    code: InstallErrorCode,
    meta: DeployPackage,
    message: string,
  ): Promise<void> {
    if (!this.firstTime(failureKey(code, meta))) {
      log.warn("deploy failure already reported, skipping notice", {
        version: meta.version,
        code,
      });
      return;
    }
    await this.broadcast(failureNotice(code, meta, message));
  }

  /** 逐个私信收件人；某个人投递失败不影响其他人。 */
  public async broadcast(notice: InstallNotice): Promise<void> {
    for (const userId of this.options.recipients()) {
      try {
        await this.options.notify(userId, notice);
      } catch (error) {
        log.warn("deploy notice not delivered", {
          userId,
          kind: notice.kind,
          version: notice.version,
          error: formatError(error),
        });
      }
    }
  }

  private firstTime(key: string): boolean {
    if (this.reported.has(key)) {
      return false;
    }
    this.reported.add(key);
    return true;
  }
}

/** 失败去重键：同一份包 + 同一种原因。 */
function failureKey(code: InstallErrorCode, meta: DeployPackage): string {
  return `${code}:${meta.version}:${meta.sha256.slice(0, 12)}`;
}
