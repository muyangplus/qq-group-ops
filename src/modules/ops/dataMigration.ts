import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";
import type { ActivityDetailsRepository } from "../activity/activityDetailsRepository.js";
import type { ShortCodeRepository } from "../identity/shortCodeRepository.js";
import type { UserProfileRepository } from "../profile/userProfileRepository.js";
import { DEFAULT_PUNISH_ACTIONS, type PunishActions } from "../rules/groupConfigCore.js";
import type { GroupSettingsRepository } from "../rules/groupSettingsRepository.js";
import {
  LEGACY_PUNISH_KEY,
  LEGACY_RECALL_KEY,
  PUNISH_ACTIONS_KEY,
  scanLegacyData,
  type ScanResult,
} from "./dataMigrationScan.js";
import type { BackupResult } from "./dbBackup.js";

const log = getLogger("data-migration");

/**
 * 一次性数据迁移的待处理条数。
 *
 * 每一项都是**仍需处理**的条数：全部为 0 表示库里的数据已是现行格式
 * （迁移幂等，重复执行不会重复改写）。
 */
export interface MigrationCounts {
  /** `group_settings` 里需要改写的行：裸字符串值、含四位年级的年级名单。 */
  settings: number;
  /** 还在用 `keywordPunish` / `keywordRecall` 的群（折算成 `punishActions` 并删掉老键）。 */
  legacyPunishGroups: number;
  /** `user_profiles` 里四位年份的条数。 */
  profileYears: number;
  /** `activity_details` 里含小写字母的活动码条数。 */
  activityCodes: number;
  /** `activity_details` 里含四位年级的条数。 */
  activityYears: number;
  /** `short_codes` 里含小写字母的条数。 */
  shortCodes: number;
}

export function totalPending(counts: MigrationCounts): number {
  return Object.values(counts).reduce((sum, value) => sum + value, 0);
}

export interface DataMigrationDeps {
  settings?: GroupSettingsRepository | undefined;
  profiles?: UserProfileRepository | undefined;
  activityDetails?: ActivityDetailsRepository | undefined;
  shortCodes?: ShortCodeRepository | undefined;
  /** 迁移**执行前**自动备份数据库（SQLite 文件副本）；缺省表示不备份。 */
  backup?: (() => Promise<BackupResult> | BackupResult) | undefined;
  /** 新短码 / 活动码生成器：线上用与业务同一份全局码池，保证不与现有码重码。 */
  generateCode: () => string;
  /** 等排队的写入都落库：改写前后各等一次，免得重载时把还没写的丢掉。 */
  flush?: (() => Promise<void>) | undefined;
  /** 迁移完成后重载内存态（配置 / 个人资料 / 短码 / 活动）。 */
  reload?: (() => Promise<void>) | undefined;
}

/**
 * 一次性数据迁移：把库里早期版本写下的内容转成现行格式。
 *
 * 只做**存储层改写**，不参与业务读取；迁移完成后主体代码不再兼容老格式。
 * 四类目标：
 * 1. `group_settings` 的裸字符串值（早期直接写字符串，未做 JSON 编码）；
 * 2. `keywordPunish` + `keywordRecall` 折算成 `punishActions`（五动作集合）；
 * 3. 四位年份（`2022`）收敛成两位（`22`）：群规则的年级名单、个人资料、活动报名限制；
 * 4. 含小写字母的短码 / 活动码，重新生成为「数字 + 大写字母」。
 */
export class DataMigrationService {
  private backupResult: BackupResult | undefined;

  public constructor(private readonly deps: DataMigrationDeps) {}

  /** 四张表都接上仓储才具备迁移能力（缺库时只读预览与执行都无意义）。 */
  public get persistent(): boolean {
    return (
      this.deps.settings !== undefined &&
      this.deps.profiles !== undefined &&
      this.deps.activityDetails !== undefined &&
      this.deps.shortCodes !== undefined
    );
  }

  /** 只读预览：扫描待迁移条数，不改库。 */
  public async plan(): Promise<MigrationCounts> {
    return countsOf(await scanLegacyData(this.deps));
  }

  /** 最近一次迁移前的自动备份结果（卡片用它展示备份到哪了）。 */
  public get lastBackup(): BackupResult | undefined {
    return this.backupResult;
  }

  /** 执行迁移（幂等）：先扫描再改写，改完重载内存态。返回本次改写的条数。 */
  public async run(): Promise<MigrationCounts> {
    if (!this.persistent) {
      throw new Error("数据迁移需要已连接的数据库");
    }
    await this.deps.flush?.();
    const scan = await scanLegacyData(this.deps);
    const counts = countsOf(scan);
    if (totalPending(counts) === 0) {
      return counts;
    }
    // 先备份再改写：备份失败只警告，不拦住迁移（卡片上如实显示）
    this.backupResult = await this.runBackup();
    await this.apply(scan);
    await this.deps.flush?.();
    await this.deps.reload?.();
    log.info("legacy data migrated", { ...counts });
    return counts;
  }

  private async runBackup(): Promise<BackupResult | undefined> {
    if (!this.deps.backup) {
      return undefined;
    }
    try {
      const result = await this.deps.backup();
      if (result.ok) {
        log.info("database backed up before migration", { path: result.path });
      } else {
        log.warn("database backup failed before migration", { detail: result.detail });
      }
      return result;
    } catch (error) {
      const detail = formatError(error);
      log.warn("database backup threw before migration", { error: detail });
      return { ok: false, detail };
    }
  }

  private async apply(scan: ScanResult): Promise<void> {
    const { settings, profiles, activityDetails, shortCodes, generateCode } = this.deps;
    if (settings) {
      for (const rewrite of scan.rewrites) {
        await settings.save(rewrite);
      }
      for (const edit of scan.legacyPunish) {
        if (!edit.hasNewRow) {
          await settings.save({
            groupId: edit.groupId,
            key: PUNISH_ACTIONS_KEY,
            value: JSON.stringify(
              punishActionsFromLegacy(edit.punish, edit.recall),
            ),
          });
        }
        await settings.remove(edit.groupId, LEGACY_RECALL_KEY);
        await settings.remove(edit.groupId, LEGACY_PUNISH_KEY);
      }
    }
    if (profiles) {
      for (const profile of scan.profiles) {
        await profiles.save(profile);
      }
    }
    if (activityDetails) {
      for (const edit of scan.activities) {
        // 换码在写入时取，保证预览（plan）不占用码池
        const details = edit.codeChanged
          ? { ...edit.details, code: generateCode() }
          : edit.details;
        await activityDetails.save(details);
      }
    }
    if (shortCodes) {
      for (const entry of scan.codes) {
        await shortCodes.replaceCode(entry.code, {
          ...entry,
          code: generateCode(),
        });
      }
    }
  }
}

function countsOf(scan: ScanResult): MigrationCounts {
  return {
    settings: scan.rewrites.length,
    legacyPunishGroups: scan.legacyPunish.length,
    profileYears: scan.profiles.length,
    activityCodes: scan.activities.filter((edit) => edit.codeChanged).length,
    activityYears: scan.activities.filter((edit) => edit.yearsChanged).length,
    shortCodes: scan.codes.length,
  };
}

/**
 * 老字段折算（迁移专用）：`keywordPunish` 枚举 + `keywordRecall` 布尔 → 五动作集合。
 *
 * - `none` → 只警告（默认开）
 * - `mute` → 禁言（+警告）
 * - `kick` → 踢出（+警告）
 * - `kick_blacklist` → 踢出 + 拉黑（+警告）
 * - `keywordRecall` → 撤回
 */
function punishActionsFromLegacy(punish: unknown, recall: unknown): PunishActions {
  const actions: PunishActions = { ...DEFAULT_PUNISH_ACTIONS };
  if (recall === true) {
    actions.recall = true;
  }
  switch (punish) {
    case "mute":
      actions.mute = true;
      break;
    case "kick":
      actions.kick = true;
      break;
    case "kick_blacklist":
      actions.kick = true;
      actions.blacklist = true;
      break;
    default:
      break;
  }
  return actions;
}
