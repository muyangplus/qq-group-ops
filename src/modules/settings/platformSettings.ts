import type { Settings } from "../../kernel/config.js";
import type { PlatformSettingsRepository } from "./platformSettingsRepository.js";
import { WriteQueue } from "../../infra/db/writeQueue.js";
import { getLogger } from "../../kernel/logger.js";
import {
  definitionOf,
  findDefinition,
  type HotSettingKey,
  parseStored,
  SETTING_DEFINITIONS,
  type SettingDefinition,
} from "./settingDefinitions.js";

const log = getLogger("platform-settings");

export {
  definitionOf,
  findDefinition,
  findDefinitionByEnvKey,
  HOT_SETTING_KEYS,
  type HotSettingKey,
  IMPORTED_FROM_ENV_KEYS,
  isEnvBacked,
  SETTING_DEFINITIONS,
  type SettingDefinition,
} from "./settingDefinitions.js";

/**
 * 「这一项已经从 `.env` 导入过」的留痕键前缀（存在同一张 `platform_settings` 表里）。
 *
 * 为什么不看「库里有没有覆盖行」来判断「迁移做过没有」：那样 `/config clear`（删掉覆盖行）
 * 之后，下一次启动会把 `.env` 里的旧值**又导回来** —— 于是「`/config clear` 回内置默认」
 * 只在本次进程内成立，和面板文案、`.env.example` 的说法直接矛盾。留痕是**只写一次**的
 * 事实记录，`clear()` 不会动它，所以迁移真的只做一次。
 *
 * 只在「确实写库了」时留痕：坏值 / 与内置默认相同**不留痕** —— 用户把 `.env` 那一行改好之后
 * 还要能重新导入（留了痕就永远不生效了）。
 */
export const ENV_IMPORT_MARKER_PREFIX = "__env_import__:";

/**
 * 生效值的来源。
 *
 * ⚠️ `env` 是历史命名：它表示「**没被覆盖**、用的是启动默认值」。除 `envBacked` 的项以外，
 * 那个默认值来自**代码内置值**而不是当前 `.env`（`.env` 只在启动时导入一次，见 ADR-0066）——
 * 所以展示文案必须按 `definition.envBacked` 区分，别一律写「`.env` 默认」。
 */
export type SettingSource = "env" | "override";

export interface SettingView {
  definition: SettingDefinition;
  value: number | boolean | string;
  source: SettingSource;
  /** 数据库里存的原始 JSON 文本（有覆盖时才有）。 */
  raw?: string;
  /** 只能从这几个里选的项才有。 */
  choices?: readonly SettingChoice[];
}

export interface SettingChoice {
  value: string;
  label: string;
}

/**
 * 平台配置的**单一来源**：默认值来自代码（`Settings` 里 `loadSettings()` 填的内置默认值，
 * 除了 `displayTimezone` 这类核心项来自 `.env`），数据库覆盖优先 ——
 * 服务在**用的时候**读 `get()`，所以改完立即生效（不需要重启）。
 *
 * `.env` 里写了热改项时，启动过程会把它们**导入库一次**（`settingsImport.ts`，ADR-0066）：
 * 导入之后 `sourceOf()` 就是 `override`，`.env` 再改也不再有任何影响。
 *
 * 加载时的坏值（手改过的库 / 老版本写坏）只跳过并记进 `issues`：配置读不出来
 * 就该退回内置默认，不能让启动失败。
 */
export class PlatformSettingsStore {
  private readonly queue: WriteQueue | undefined;
  private readonly overrides = new Map<HotSettingKey, string>();
  /** 「已经从 `.env` 导入过」的留痕（见 `ENV_IMPORT_MARKER_PREFIX`）：`clear()` 不动它。 */
  private readonly importedFromEnv = new Map<HotSettingKey, string>();
  private readonly changes: Array<(key: HotSettingKey) => void> = [];
  private readonly problems: string[] = [];
  private readonly choices = new Map<HotSettingKey, () => readonly SettingChoice[]>();
  private current: Settings;

  public constructor(
    private readonly base: Settings,
    private readonly repository?: PlatformSettingsRepository,
    queue?: WriteQueue,
  ) {
    this.queue = repository ? (queue ?? new WriteQueue()) : undefined;
    this.current = { ...base };
  }

  /** 有没有持久化后端（纯内存数据库 / 单测里没有）：没有时改配置只作用于本进程。 */
  public get persistent(): boolean {
    return this.repository !== undefined;
  }

  /** 从数据库读覆盖值并算出生效值（幂等，可重复调用）。 */
  public async load(): Promise<void> {
    this.overrides.clear();
    this.importedFromEnv.clear();
    this.problems.length = 0;
    this.current = { ...this.base };
    if (!this.repository) {
      return;
    }
    for (const row of await this.repository.findAll()) {
      // 导入留痕不是配置项：不进 `list()`、不算坏值（见 ENV_IMPORT_MARKER_PREFIX）
      if (row.key.startsWith(ENV_IMPORT_MARKER_PREFIX)) {
        const marked = row.key.slice(ENV_IMPORT_MARKER_PREFIX.length);
        const definition = findDefinition(marked);
        if (definition) {
          this.importedFromEnv.set(definition.key, row.value);
        } else {
          log.warn("unknown env-import marker ignored", { key: row.key });
        }
        continue;
      }
      const definition = findDefinition(row.key);
      if (!definition) {
        this.problems.push(`未知配置项被忽略：${row.key}`);
        continue;
      }
      const parsed = parseStored(row.value, definition);
      if (!parsed.ok) {
        this.problems.push(`${definition.label}：${parsed.error}`);
        continue;
      }
      this.apply(definition.key, parsed.value);
      this.overrides.set(definition.key, row.value);
    }
    if (this.overrides.size > 0) {
      log.info("platform settings overridden", {
        keys: [...this.overrides.keys()],
      });
    }
  }

  /**
   * 这一项有没有「已经从 `.env` 导入过」的留痕。
   *
   * 导入器靠它保证**一次性**：留痕在，就说明这一项的生效值已经以库为准了 ——
   * 之后哪怕 `/config clear` 把覆盖行删掉，也不该再从 `.env` 导回来。
   */
  public wasImportedFromEnv(key: HotSettingKey): boolean {
    return this.importedFromEnv.has(key);
  }

  /**
   * 记下「这一项已经从 `.env` 导入过」（导入器在**真的写库之后**调用）。
   *
   * 纯内存模式只记在本进程；有仓储时同时落库（走同一个写队列，调用方接着 `flush()`）。
   */
  public async markImportedFromEnv(
    key: HotSettingKey,
    raw: string,
    at: Date = new Date(),
  ): Promise<void> {
    const definition = definitionOf(key);
    const value = JSON.stringify({
      envKey: definition.envKey,
      raw,
      importedAt: at.toISOString(),
    });
    this.importedFromEnv.set(key, value);
    this.enqueue("platform-setting.import-marker", (repository) =>
      repository.save({ key: `${ENV_IMPORT_MARKER_PREFIX}${key}`, value }),
    );
  }

  /** 生效值（**用的时候读**，因此改完立即生效）。 */
  public get<K extends HotSettingKey>(key: K): Settings[K] {
    return this.current[key];
  }

  /** 生效值（键是运行时才知道的字符串时用；找不到就是无效键）。 */
  public valueOf(key: string): number | boolean | string | undefined {
    const definition = findDefinition(key);
    return definition ? this.current[definition.key] : undefined;
  }

  public sourceOf(key: HotSettingKey): SettingSource {
    return this.overrides.has(key) ? "override" : "env";
  }

  /** 加载时发现的问题（坏值 / 未知键），供 `/status proc` 与 `/config` 展示。 */
  public get issues(): readonly string[] {
    return [...this.problems];
  }

  public list(): SettingView[] {
    return SETTING_DEFINITIONS.map((definition) => this.viewOf(definition));
  }

  /** 改一项（校验 → 落库 → 立即生效）；返回解析后的值或中文错误。 */
  public async set(
    key: string,
    raw: string,
  ): Promise<{ ok: true; view: SettingView } | { ok: false; error: string }> {
    const definition = findDefinition(key);
    if (!definition) {
      return { ok: false, error: `不存在名为「${key}」的可修改配置项` };
    }
    const parsed = definition.parse(raw);
    if (!parsed.ok) {
      return { ok: false, error: parsed.error };
    }
    const choices = this.choices.get(definition.key)?.();
    if (choices && !choices.some((choice) => choice.value === parsed.value)) {
      const names = choices.map((choice) => choice.value).join("、");
      return { ok: false, error: `${definition.label}仅可选：${names}` };
    }
    const stored = JSON.stringify(parsed.value);
    this.overrides.set(definition.key, stored);
    this.apply(definition.key, parsed.value);
    this.enqueue("platform-setting.save", (repository) =>
      repository.save({ key: definition.key, value: stored }),
    );
    this.notify(definition.key);
    return { ok: true, view: this.viewOf(definition) };
  }

  /** 恢复成启动默认值（内置默认；`displayTimezone` 这类核心项则是 `.env` 值）。 */
  public async clear(key: string): Promise<{ ok: boolean; error?: string }> {
    const definition = findDefinition(key);
    if (!definition) {
      return { ok: false, error: `不存在名为「${key}」的可修改配置项` };
    }
    if (!this.overrides.has(definition.key)) {
      return { ok: true };
    }
    this.overrides.delete(definition.key);
    this.apply(definition.key, this.base[definition.key]);
    this.enqueue("platform-setting.remove", (repository) =>
      repository.remove(definition.key),
    );
    this.notify(definition.key);
    return { ok: true };
  }

  /**
   * 给一项配上可选值（运行时才知道有哪些，例如镜像清单）。
   *
   * 只管**新改的值**：库里存着的值后来不在可选范围里，仍照原样读出来，由用它的地方报错。
   */
  public offerChoices(
    key: HotSettingKey,
    choices: () => readonly SettingChoice[],
  ): void {
    this.choices.set(key, choices);
  }

  /** 注册「这一项变了」的推送回调（需要在系统里主动生效的那些项用）。 */
  public onChange(listener: (key: HotSettingKey) => void): void {
    this.changes.push(listener);
  }

  public async flush(): Promise<void> {
    await this.queue?.flush();
  }

  private enqueue(
    label: string,
    write: (repository: PlatformSettingsRepository) => Promise<void>,
  ): void {
    const { repository } = this;
    if (repository) {
      this.queue?.enqueue(label, () => write(repository));
    }
  }

  private viewOf(definition: SettingDefinition): SettingView {
    const raw = this.overrides.get(definition.key);
    const choices = this.choices.get(definition.key)?.();
    return {
      definition,
      value: this.current[definition.key],
      source: raw === undefined ? "env" : "override",
      ...(raw !== undefined ? { raw } : {}),
      ...(choices ? { choices } : {}),
    };
  }

  private apply(key: HotSettingKey, value: number | boolean | string): void {
    (this.current as unknown as Record<string, unknown>)[key] = value;
  }

  private notify(key: HotSettingKey): void {
    for (const listener of this.changes) {
      listener(key);
    }
  }
}
