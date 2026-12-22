import type { AdminApiEntityRef } from "../entityRef.js";

/** 某个群的规则覆盖（`/api/rules`）：原始覆盖行，合并生效值的逻辑在机器人侧。 */
export interface AdminApiRulesView {
  groupId: string;
  /** 群展示信息（群号 → 短码 → 截断 id）；全局默认群的 `officialId` 是 `__default__`。 */
  group: AdminApiEntityRef;
  /** `group_configs` + `group_settings` 合并出的**覆盖字段**（没有覆盖时为 null）。 */
  override: Record<string, unknown> | null;
  /** `group_settings` 的键值覆盖（关键词等扩展字段）。 */
  settings: Array<{ key: string; value: string }>;
  /**
   * 合并全局默认后的**生效配置**（只读巡检模式不提供：它没有内存态服务）。
   *
   * 写端点校验「我改的到底生效成什么」要靠它；缺省时前端只展示覆盖字段。
   */
  effective?: Record<string, unknown> | undefined;
}

/** 覆盖率总览里的一行（`GET /api/rules/overrides`，平台超管 240）。 */
export interface AdminApiRuleOverrideItem {
  groupId: string;
  /** 群展示信息（群号 → 短码 → 截断 id）。 */
  group: AdminApiEntityRef;
  /** 该群显式覆盖的字段（按持久化顺序）。 */
  fields: string[];
  /** 字段的展示名（与 `fields` 一一对应）。 */
  labels: string[];
  /** 覆盖字段数（= `fields.length`，界面直接显示）。 */
  fieldCount: number;
}

export interface AdminApiRuleOverridesView {
  items: AdminApiRuleOverrideItem[];
  /** 有覆盖的群数 / 覆盖字段总条数（界面的「共 N 个群 · M 个字段」）。 */
  totalGroups: number;
  totalFields: number;
}

/** 一次改多项里单条字段的 diff（生效值的 旧值 → 新值）。 */
export interface AdminApiRuleChange {
  field: string;
  label: string;
  before: string;
  after: string;
}

/** 规则写回执。 */
export interface AdminApiRuleUpdateResult {
  groupId: string;
  /** `global` = 写的是全局默认规则（`__default__`）。 */
  locale: "global" | "group";
  fields: string[];
  /** 逐字段 diff（单字段也是长度 1），界面用它做「改了什么」的回执与审计同源。 */
  changes: AdminApiRuleChange[];
  message: string;
}

/** 规则关键词批量增删的结果（P2 写）。 */
export interface AdminApiRuleKeywordsResult {
  /** 改完之后的**完整**关键词表（与 `/rules` 显示的是同一份：已 trim、去重、排序）。 */
  keywords: string[];
  added: string[];
  removed: string[];
  /** 被跳过的词与原因（已存在 / 不存在 / 超长 / 空）—— **不静默**，界面要如实显示。 */
  skipped: Array<{ word: string; reason: string }>;
  message: string;
}

/** 恢复继承（字段级 / 整群）的结果（P2 写）。 */
export interface AdminApiRuleResetResult {
  groupId: string;
  /** `fields` = 只清了这些字段；`all` = 整群覆盖全部重置。 */
  scope: "fields" | "all";
  fields: string[];
  /** 清完之后**仍在覆盖**的字段（界面据此刷新「覆盖中」标记）。 */
  overriddenFields: string[];
  message: string;
}

/** 群规则：读端点的数据源。 */
export interface AdminApiRulesReaders {
  rules(groupId: string): Promise<AdminApiRulesView>;
  /**
   * 规则覆盖率总览（`GET /api/rules/overrides`，平台超管 240）：
   * 哪些群覆盖了哪些字段 —— 与机器人 `/rules overrides` 同一数据源，一次全给、不翻页。
   */
  ruleOverrides?: (() => Promise<AdminApiRuleOverridesView>) | undefined;
}

/** 群规则：写操作。 */
export interface AdminApiRulesWriters {
  updateRule(
    groupId: string,
    field: string,
    value: string,
    actorId: string,
  ): Promise<AdminApiRuleUpdateResult>;
  /**
   * 一次改多项（收尾批次 E）：`{ group, updates: [{ field, value }] }`。
   *
   * **先全部解析、再落库**：任一项不合法 → 整体 400（不写半套）；回执带逐字段 diff。
   * 单字段写是它的特例（`updateRule`）。
   */
  updateRules(input: {
    group: string;
    updates: Array<{ field: string; value: string }>;
    actorId: string;
  }): Promise<AdminApiRuleUpdateResult>;
  /**
   * 规则关键词**逐条**增删（可批量提交，逐词按指令层同一套规则校验）。
   *
   * 单个词失败（已存在 / 不存在 / 超长）**不整批失败**，而是进 `skipped` 并如实回给界面 ——
   * 批量操作里因为一个重复词整批回滚更难用。门槛同 `PUT /api/rules`：本群 130 / 全局 240。
   */
  addRuleKeywords(input: {
    groupId: string;
    words: string[];
    actorId: string;
  }): Promise<AdminApiRuleKeywordsResult>;
  removeRuleKeywords(input: {
    groupId: string;
    words: string[];
    actorId: string;
  }): Promise<AdminApiRuleKeywordsResult>;
  /**
   * 恢复继承：只清指定字段的覆盖（`clearFields`），或整群重置（`removeOverride`）。
   *
   * 与指令层「恢复本页继承 / 恢复全部继承」同一套存储方法；**不可逆**（覆盖行被清掉），
   * 界面必须二次确认。门槛同 `PUT /api/rules`。
   */
  resetRuleFields(input: {
    groupId: string;
    fields: string[];
    actorId: string;
  }): Promise<AdminApiRuleResetResult>;
  resetRuleGroup(input: {
    groupId: string;
    actorId: string;
  }): Promise<AdminApiRuleResetResult>;
}
