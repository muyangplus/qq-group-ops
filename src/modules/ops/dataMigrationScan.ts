import type { ActivityDetails } from "../activity/activity.js";
import type { ActivityDetailsRepository } from "../activity/activityDetailsRepository.js";
import type {
  ShortCodeEntry,
  ShortCodeRepository,
} from "../identity/shortCodeRepository.js";
import type { UserProfileRepository } from "../profile/userProfileRepository.js";
import type { UserProfile } from "../profile/userProfiles.js";
import type {
  GroupSetting,
  GroupSettingsRepository,
} from "../rules/groupSettingsRepository.js";

/** 数据迁移的**只读扫描**：找出仍是老格式的行。改写在 `dataMigration.ts`。 */

/** `punishActions` 在 `group_settings` 里的键；老键折算后写入它。 */
export const PUNISH_ACTIONS_KEY = "punishActions";
export const LEGACY_PUNISH_KEY = "keywordPunish";
export const LEGACY_RECALL_KEY = "keywordRecall";
const YEAR_LIST_KEYS = new Set(["allowYears", "denyYears"]);

/** 一行 `group_settings` 的改写。 */
interface SettingRewrite {
  groupId: string;
  key: string;
  value: string;
}

/** 一个群里待折算的老处罚字段。 */
interface LegacyPunishEdit {
  groupId: string;
  /** 该群是否已经有 `punishActions`：有则只清理老键，不覆盖新值。 */
  hasNewRow: boolean;
  recall: unknown;
  punish: unknown;
}

/** 一个活动的改写：换码与年级收敛可能同时发生。 */
interface ActivityEdit {
  details: ActivityDetails;
  codeChanged: boolean;
  yearsChanged: boolean;
}

export interface ScanResult {
  rewrites: SettingRewrite[];
  legacyPunish: LegacyPunishEdit[];
  profiles: UserProfile[];
  activities: ActivityEdit[];
  codes: ShortCodeEntry[];
}

/** 参与扫描的仓储；没接上的那张表按「没有待迁移项」处理。 */
export interface ScanSources {
  settings?: GroupSettingsRepository | undefined;
  profiles?: UserProfileRepository | undefined;
  activityDetails?: ActivityDetailsRepository | undefined;
  shortCodes?: ShortCodeRepository | undefined;
}

export async function scanLegacyData(sources: ScanSources): Promise<ScanResult> {
  const { settings, profiles, activityDetails, shortCodes } = sources;
  return {
    ...scanSettings((await settings?.findAll()) ?? []),
    profiles: scanProfiles((await profiles?.findAll()) ?? []),
    activities: ((await activityDetails?.findAll()) ?? []).flatMap(scanActivity),
    codes: ((await shortCodes?.findAll()) ?? []).filter(({ code }) => hasLowercase(code)),
  };
}

function scanSettings(
  rows: readonly GroupSetting[],
): Pick<ScanResult, "rewrites" | "legacyPunish"> {
  const migratedGroups = new Set(
    rows.filter((row) => row.key === PUNISH_ACTIONS_KEY).map((row) => row.groupId),
  );
  const rewrites: SettingRewrite[] = [];
  const legacy = new Map<string, LegacyPunishEdit>();
  for (const { groupId, key, value } of rows) {
    const decoded = decodeSettingValue(value);
    if (decoded.bare) {
      rewrites.push({ groupId, key, value: JSON.stringify(value) });
    }
    if (key === LEGACY_RECALL_KEY || key === LEGACY_PUNISH_KEY) {
      const edit = legacy.get(groupId) ?? {
        groupId,
        hasNewRow: migratedGroups.has(groupId),
        recall: undefined,
        punish: undefined,
      };
      edit[key === LEGACY_RECALL_KEY ? "recall" : "punish"] = decoded.value;
      legacy.set(groupId, edit);
      continue;
    }
    const years = YEAR_LIST_KEYS.has(key) ? collapseYearList(decoded.value) : undefined;
    if (years) {
      rewrites.push({ groupId, key, value: JSON.stringify(years) });
    }
  }
  return { rewrites, legacyPunish: [...legacy.values()] };
}

function scanProfiles(profiles: readonly UserProfile[]): UserProfile[] {
  return profiles
    .map((profile) => ({ profile, year: collapseYear(profile.year) }))
    .filter(({ profile, year }) => year !== profile.year)
    .map(({ profile, year }) => ({ ...profile, year }));
}

function scanActivity(details: ActivityDetails): ActivityEdit[] {
  const codeChanged = hasLowercase(details.code);
  const allowYears = collapseYearList(details.rules.allowYears);
  const denyYears = collapseYearList(details.rules.denyYears);
  const yearsChanged = allowYears !== undefined || denyYears !== undefined;
  if (!codeChanged && !yearsChanged) {
    return [];
  }
  const rules = {
    ...details.rules,
    ...(allowYears ? { allowYears } : {}),
    ...(denyYears ? { denyYears } : {}),
  };
  return [{ details: { ...details, rules }, codeChanged, yearsChanged }];
}

function hasLowercase(code: string): boolean {
  return code !== code.toUpperCase();
}

interface DecodedSetting {
  value: unknown;
  /** 值不是合法 JSON（早期直接写入的裸字符串）。 */
  bare: boolean;
}

/** 读 `group_settings` 的值：合法 JSON 就解析，否则原样返回并标记为裸字符串。 */
function decodeSettingValue(raw: string): DecodedSetting {
  try {
    return { value: JSON.parse(raw) as unknown, bare: false };
  } catch {
    return { value: raw, bare: true };
  }
}

/** 四位年份 → 两位（`2022` → `22`）；其它值原样返回。 */
function collapseYear(value: string): string {
  const trimmed = value.trim();
  return /^\d{4}$/u.test(trimmed) ? trimmed.slice(2) : value;
}

/** 年级名单里是否有四位写法；有则返回收敛后的新数组，否则 `undefined`。 */
function collapseYearList(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    return undefined;
  }
  const items = value as string[];
  const next = items.map((item) => collapseYear(item));
  return next.some((item, index) => item !== items[index]) ? next : undefined;
}
