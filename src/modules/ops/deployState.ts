import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { formatError } from "../../bot/commandKit.js";
import { getLogger } from "../../kernel/logger.js";
import type { DeployState } from "./deployTypes.js";
import { readJsonRecord, str } from "./jsonFile.js";

const log = getLogger("deploy-installer");

/** 部署状态文件（`{appliedVersion, appliedSha, previousVersion, previousSha}`）。 */
export const DEPLOY_STATE_FILE = "data/deploy-state.json";

/** 回执文件（人可读的最近一次部署结果；运维 SOP 直接 `cat` 它）。 */
export const DEPLOY_RECEIPT_FILE = "data/deploy-receipt.json";

/** 读部署状态（缺文件 / 坏 JSON → `undefined`：诊断信息永远不能让启动或巡检失败）。 */
export function readDeployState(file: string): DeployState | undefined {
  try {
    const record = readJsonRecord(file);
    if (!record) {
      return undefined;
    }
    return {
      appliedVersion: str(record.appliedVersion),
      appliedSha: str(record.appliedSha),
      previousVersion: str(record.previousVersion),
      previousSha: str(record.previousSha),
    };
  } catch (error) {
    log.debug("deploy state unreadable", { file, error: formatError(error) });
    return undefined;
  }
}

export function writeDeployState(file: string, state: DeployState): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

/** 部署回执（成功 / 失败都写；运维 SOP 直接 `cat data/deploy-receipt.json`）。 */
export interface DeployReceipt {
  at: string;
  actor: string;
  ok: boolean;
  code: string;
  version: string;
  message: string;
  fromVersion?: string | undefined;
}

export function readDeployReceipt(file: string = DEPLOY_RECEIPT_FILE): DeployReceipt | undefined {
  try {
    const record = readJsonRecord(file);
    if (!record) {
      return undefined;
    }
    return {
      at: str(record.at),
      actor: str(record.actor),
      ok: record.ok === true,
      code: str(record.code),
      version: str(record.version),
      message: str(record.message),
      ...(typeof record.fromVersion === "string" ? { fromVersion: record.fromVersion } : {}),
    };
  } catch (error) {
    log.debug("deploy receipt unreadable", { file, error: formatError(error) });
    return undefined;
  }
}

export function writeReceipt(file: string, receipt: DeployReceipt): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
  } catch (error) {
    log.warn("deploy receipt write failed", { file, error: formatError(error) });
  }
}
