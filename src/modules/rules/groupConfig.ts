import type { GroupConfigRepository } from "./groupConfigRepository.js";
import type { GroupSettingsRepository } from "./groupSettingsRepository.js";
import { WriteQueue } from "../../infra/db/writeQueue.js";
import {
  applyOverride,
  applySettingField,
  cloneConfig,
  DEFAULT_CONFIG,
  DEFAULT_GROUP_ID,
  type EffectiveGroupConfig,
  fieldsFromConfig,
  type GroupConfig,
  type GroupConfigOverride,
  type GroupSettingKey,
  hasAnyField,
  normalizeLists,
  normalizeOverride,
  overriddenFieldsOf,
  parseSettingValue,
  PERSISTED_FIELD_ORDER,
  SETTING_FIELDS,
  SQL_FIELDS,
} from "./groupConfigCore.js";

export { DEFAULT_GROUP_ID, PERSISTED_CONFIG_FIELDS, SETTING_FIELDS } from "./groupConfigCore.js";
export type { EffectiveGroupConfig, GroupConfig, GroupConfigOverride, GroupSettingKey, PersistedConfigField } from "./groupConfigCore.js";

type ConfigField = keyof GroupConfigOverride;

/**
 * 群规则配置：全局默认 + 单群字段级覆盖（类型、常量与纯函数见 `groupConfigCore.ts`）。
 *
 * 读走内存，写进队列顺序落库；`__default__` 代表全局默认规则。
 */
export class GroupConfigStore {
  /** 构造函数（或内置默认值）提供的初始配置，用于 reset 与 reload 的基准。 */
  private readonly builtinConfig: EffectiveGroupConfig;
  /** 构造函数提供的「种子默认」（builtin + 构造函数显式项），全局清字段时回落到这里。 */
  private readonly seedDefault: EffectiveGroupConfig;
  /** 种子默认里被构造函数显式指定的字段（清持久化覆盖后仍算「显式」，不显示成继承）。 */
  private readonly seedFields: ReadonlySet<ConfigField>;
  /** 当前生效的全局默认配置：builtin + 持久化的全局覆盖。 */
  private defaultConfig: EffectiveGroupConfig;
  private readonly overrides = new Map<string, GroupConfigOverride>();
  /** 每个群**显式覆盖**过的字段（含关键词，值等于默认值也算覆盖），用于「恢复本页继承」。 */
  private readonly overridden = new Map<string, Set<ConfigField>>();
  /** 全局默认规则里**显式覆盖**过的字段（其余回落 builtinDefault）。 */
  private readonly overriddenDefault = new Set<ConfigField>();
  private readonly repository: GroupConfigRepository | undefined;
  private readonly settingsRepository: GroupSettingsRepository | undefined;
  private readonly queue: WriteQueue | undefined;

  public constructor(
    defaultConfig: GroupConfig = { groupId: DEFAULT_GROUP_ID },
    repository?: GroupConfigRepository,
    queue?: WriteQueue,
    settingsRepository?: GroupSettingsRepository,
  ) {
    this.builtinConfig = {
      ...DEFAULT_CONFIG,
      ...normalizeLists(defaultConfig),
      groupId: DEFAULT_GROUP_ID,
    };
    this.defaultConfig = cloneConfig(this.builtinConfig);
    this.seedDefault = cloneConfig(this.builtinConfig);
    // 构造函数传入的默认值等价于「显式配置的种子默认」
    this.seedFields = new Set(overriddenFieldsOf(defaultConfig));
    this.overriddenDefault = new Set(this.seedFields);
    this.repository = repository;
    this.settingsRepository = settingsRepository;
    this.queue =
      repository || settingsRepository ? (queue ?? new WriteQueue()) : undefined;
  }

  public get persistent(): boolean {
    return this.repository !== undefined || this.settingsRepository !== undefined;
  }

  /**
   * 从数据库载入配置。
   *
   * - `group_configs`：`__default__` 行代表全局规则，其余行是单群覆盖；
   * - `group_settings`：扩展键值，`__default__` 同样代表全局。
   */
  public async load(): Promise<void> {
    if (!this.repository && !this.settingsRepository) {
      return;
    }
    this.overrides.clear();
    this.overridden.clear();
    this.defaultConfig = cloneConfig(this.seedDefault);
    this.overriddenDefault.clear();
    // 构造函数显式给的种子字段，重启后仍算「显式」（清持久化覆盖改不掉它们，见 ADR-0072）
    for (const field of this.seedFields) {
      this.overriddenDefault.add(field);
    }

    if (this.repository) {
      const overrides = await this.repository.findAll();
      for (const override of overrides) {
        this.applyLoadedOverride(override);
      }
    }
    if (this.settingsRepository) {
      const settings = await this.settingsRepository.findAll();
      for (const setting of settings) {
        const parsed = parseSettingValue(setting.value);
        if (parsed === undefined) {
          continue;
        }
        const patch: GroupConfigOverride = { groupId: setting.groupId };
        if (!applySettingField(patch, setting.key, parsed)) {
          continue;
        }
        this.applyLoadedOverride(patch);
      }
    }
  }

  public async flush(): Promise<void> {
    await this.queue?.flush();
  }

  /** 当前生效的全局默认配置。 */
  public get default(): EffectiveGroupConfig {
    return cloneConfig(this.defaultConfig);
  }

  /** 内置初始配置（不含持久化的全局覆盖），用于重置全局规则。 */
  public get builtinDefault(): EffectiveGroupConfig {
    return cloneConfig(this.builtinConfig);
  }

  public get(groupId: string): EffectiveGroupConfig {
    const override = this.overrides.get(groupId);
    return override
      ? applyOverride(this.defaultConfig, override)
      : { ...this.defaultConfig, groupId };
  }

  /**
   * 局部更新配置。
   *
   * - `groupId` 为普通群时更新单群覆盖，会与已有覆盖合并，
   *   因此 `/rules set keywords ...` 之后的 `/rules set autoApprove on` 不会把关键词重置掉；
   * - `groupId` 为 `__default__` 时更新**全局默认规则**，影响所有未单独覆盖该字段的群。
   */
  public setOverride(override: GroupConfigOverride): void {
    if (override.groupId === DEFAULT_GROUP_ID) {
      this.setDefaultOverride(override);
      return;
    }
    const existing = this.overrides.get(override.groupId);
    const merged = normalizeOverride({
      ...existing,
      ...override,
      groupId: override.groupId,
    });
    this.overrides.set(override.groupId, merged);
    const overridden = this.overriddenSet(override.groupId);
    for (const field of overriddenFieldsOf(override)) {
      overridden.add(field);
    }
    this.persistGroupOverride(override.groupId, merged, override);
  }

  private setDefaultOverride(override: GroupConfigOverride): void {
    const normalized = normalizeOverride(override);
    this.defaultConfig = applyOverride(this.defaultConfig, normalized);
    for (const field of overriddenFieldsOf(normalized)) {
      this.overriddenDefault.add(field);
    }
    this.saveDefaultRow();
    if (normalized.keywords !== undefined) {
      this.saveKeywords(DEFAULT_GROUP_ID, this.defaultConfig.keywords);
    }
    this.saveSettings(DEFAULT_GROUP_ID, override);
  }

  /**
   * 单群持久化。
   *
   * 只有本次真的改了 SQL 字段时才写 `group_configs`，否则整行快照会把
   * 之前设置过的列清成 NULL；扩展字段单独写 `group_settings`。
   */
  private persistGroupOverride(
    groupId: string,
    merged: GroupConfigOverride,
    incoming: GroupConfigOverride,
  ): void {
    if (hasAnyField(incoming, SQL_FIELDS)) {
      this.enqueueConfig("group-config.save", (repository) =>
        repository.saveOverride(merged),
      );
    }
    if (incoming.keywords !== undefined) {
      this.saveKeywords(groupId, merged.keywords ?? []);
    }
    this.saveSettings(groupId, incoming);
  }

  /**
   * 全局规则行。
   *
   * ⚠️ 只落**显式覆盖**的字段（ADR-0072）：整行快照会把「继承种子默认」的字段也写成非空，
   * 重启后 `/rules all` 的覆盖率总览与后台规则页就会虚报一堆没配过的字段。
   * 生效值不受影响：`load()` 从种子默认起算，再叠这份显式集合。
   */
  private saveDefaultRow(): void {
    const row = fieldsFromConfig(this.defaultConfig, [...this.overriddenDefault]);
    this.enqueueConfig("group-config.default.save", (repository) =>
      repository.saveOverride(row),
    );
  }

  /** 关键词在独立表里；空列表 = 删空，重启后不会被当成显式覆盖。 */
  private saveKeywords(groupId: string, keywords: readonly string[]): void {
    const snapshot = [...keywords];
    this.enqueueConfig("group-config.keywords", (repository) =>
      repository.replaceKeywords(groupId, snapshot),
    );
  }

  private saveSettings(groupId: string, incoming: GroupConfigOverride): void {
    for (const key of SETTING_FIELDS) {
      if (incoming[key] === undefined) {
        continue;
      }
      const value = JSON.stringify(incoming[key]);
      this.enqueueSetting("group-config.setting", (repository) =>
        repository.save({ groupId, key, value }),
      );
    }
  }

  private enqueueConfig(
    label: string,
    write: (repository: GroupConfigRepository) => Promise<void>,
  ): void {
    const { repository } = this;
    if (repository) {
      this.queue?.enqueue(label, () => write(repository));
    }
  }

  private enqueueSetting(
    label: string,
    write: (repository: GroupSettingsRepository) => Promise<void>,
  ): void {
    const { settingsRepository } = this;
    if (settingsRepository) {
      this.queue?.enqueue(label, () => write(settingsRepository));
    }
  }

  private applyLoadedOverride(override: GroupConfigOverride): void {
    const fields = overriddenFieldsOf(override);
    if (override.groupId === DEFAULT_GROUP_ID) {
      this.defaultConfig = applyOverride(
        this.defaultConfig,
        normalizeOverride(override),
      );
      for (const field of fields) {
        this.overriddenDefault.add(field);
      }
      return;
    }
    const existing = this.overrides.get(override.groupId);
    this.overrides.set(
      override.groupId,
      normalizeOverride({ ...existing, ...override, groupId: override.groupId }),
    );
    const overridden = this.overriddenSet(override.groupId);
    for (const field of fields) {
      overridden.add(field);
    }
  }

  /** 该群**显式覆盖**过的字段（含 `__default__`）；只读快照。 */
  public overriddenFields(groupId: string): Set<ConfigField> {
    if (groupId === DEFAULT_GROUP_ID) {
      return new Set(this.overriddenDefault);
    }
    return new Set(this.overridden.get(groupId) ?? []);
  }

  /**
   * 清除字段级覆盖，回落到继承：
   *
   * - `group_configs` 里对应列置 `NULL`（只清列，不动其它列）；
   * - `group_settings` 里对应 KV 行删除；
   * - `__default__` 清字段 → 回落到 `builtinDefault`（种子默认）。
   *
   * 与 `removeOverride`（整群重置）不同，这里只动指定字段，其余覆盖保持不变。
   */
  public clearFields(
    groupId: string,
    fields: readonly (ConfigField)[],
  ): void {
    const targets = new Set(fields);
    if (targets.size === 0) {
      return;
    }
    const sqlTargets = SQL_FIELDS.filter((field) => targets.has(field));
    const settingTargets = SETTING_FIELDS.filter((field) => targets.has(field));
    if (groupId === DEFAULT_GROUP_ID) {
      this.clearDefaultFields(targets, sqlTargets);
    } else {
      this.clearGroupFields(groupId, targets, sqlTargets);
    }
    this.removeSettings(groupId, settingTargets);
  }

  private clearDefaultFields(
    targets: ReadonlySet<ConfigField>,
    sqlTargets: readonly ConfigField[],
  ): void {
    this.defaultConfig = {
      ...this.defaultConfig,
      ...fieldsFromConfig(this.seedDefault, [...targets]),
    };
    // 显式集合只去掉**这次清掉**的字段，其余显式覆盖（含构造函数种子项）保持不变（ADR-0072）
    for (const field of targets) {
      this.overriddenDefault.delete(field);
    }
    if (sqlTargets.length > 0) {
      this.saveDefaultRow();
    }
    if (targets.has("keywords")) {
      // **删空**而不是写回「种子关键词」：后者重启后又会虚报成「已覆盖」
      this.saveKeywords(DEFAULT_GROUP_ID, []);
    }
  }

  private clearGroupFields(
    groupId: string,
    targets: ReadonlySet<ConfigField>,
    sqlTargets: readonly ConfigField[],
  ): void {
    const remaining = { ...this.overrides.get(groupId), groupId };
    const overridden = this.overriddenSet(groupId);
    for (const field of targets) {
      delete (remaining as Partial<GroupConfigOverride>)[field];
      overridden.delete(field);
    }
    this.overrides.set(groupId, remaining);
    if (sqlTargets.some((field) => field !== "keywords")) {
      this.enqueueConfig("group-config.clear", (repository) =>
        repository.clearColumns(groupId, sqlTargets),
      );
    }
    if (targets.has("keywords")) {
      this.saveKeywords(groupId, []);
    }
  }

  /** 覆盖率总览：每个有显式覆盖的群 + 覆盖字段。 */
  public listOverrideSummaries(): Array<{
    groupId: string;
    fields: ConfigField[];
  }> {
    return [...this.overridden.keys()]
      .sort()
      .map((groupId) => {
        const overridden = this.overriddenFields(groupId);
        return {
          groupId,
          fields: PERSISTED_FIELD_ORDER.filter((field) => overridden.has(field)),
        };
      })
      .filter(({ fields }) => fields.length > 0);
  }

  private overriddenSet(groupId: string): Set<ConfigField> {
    const existing = this.overridden.get(groupId);
    if (existing) {
      return existing;
    }
    const created = new Set<ConfigField>();
    this.overridden.set(groupId, created);
    return created;
  }

  private removeSettings(
    groupId: string,
    fields: readonly GroupSettingKey[],
  ): void {
    for (const key of fields) {
      this.enqueueSetting("group-config.setting.delete", (repository) =>
        repository.remove(groupId, key),
      );
    }
  }

  /**
   * 移除覆盖：单群回落到全局默认；`__default__` 回落到内置初始配置。
   */
  public removeOverride(groupId: string): void {
    if (groupId === DEFAULT_GROUP_ID) {
      this.defaultConfig = cloneConfig(this.seedDefault);
      this.overriddenDefault.clear();
    }
    this.overrides.delete(groupId);
    this.overridden.delete(groupId);
    this.enqueueConfig("group-config.delete", (repository) =>
      repository.deleteOverride(groupId),
    );
    this.saveKeywords(groupId, []);
    this.enqueueSetting("group-config.settings.delete", (repository) =>
      repository.removeAll(groupId),
    );
  }

  public listOverrides(): GroupConfigOverride[] {
    return [...this.overrides.values()].map((override) => ({ ...override }));
  }
}
