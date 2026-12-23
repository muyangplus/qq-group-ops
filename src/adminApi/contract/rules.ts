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
  /** 现在正在用的时段；不在任何时段里（或只读巡检模式）时缺省。 */
  activeSchedule?: AdminApiActiveSchedule | undefined;
}

export interface AdminApiActiveSchedule {
  /** `每天 23:00 到次日 07:00`。 */
  time: string;
  /** 实际换掉的字段和值；群里单独设置过的项不会被全局时段换掉。 */
  rules: Record<string, unknown>;
}

/** 一个字段的状态：`own` = 单独设置的，否则是继承来的；`value` 是当时生效的值。 */
export interface AdminApiRuleFieldState {
  own: boolean;
  value: unknown;
}

/** 一条规则改动记录（`GET /api/rules/history`）。 */
export interface AdminApiRuleHistoryItem {
  changeId: string;
  at: string;
  actorId: string;
  /** 不知道是谁改的时缺省。 */
  actor?: AdminApiEntityRef | undefined;
  /** 这一条是把哪条改动改回去；普通改动时缺省。 */
  revertOf?: string | undefined;
  fields: Array<{
    field: string;
    label: string;
    before: AdminApiRuleFieldState;
    after: AdminApiRuleFieldState;
  }>;
  /** 现在改回去会怎样。 */
  revert: {
    /** 会改的字段，以及改成什么。 */
    targets: Array<{ field: string; to: AdminApiRuleFieldState }>;
    /** 后来又改过、这次不会动的字段。 */
    conflicts: string[];
  };
}

export interface AdminApiRuleHistoryView {
  /** 从新到旧。 */
  items: AdminApiRuleHistoryItem[];
}

export interface AdminApiRuleRevertResult {
  groupId: string;
  /** 改回去的字段。 */
  fields: string[];
  /** 后来又改过、没有动的字段。 */
  conflicts: string[];
  message: string;
}

/** 试一试的输入；`at` 缺省 = 现在。 */
export interface AdminApiRuleTryInput {
  groupId: string;
  text: string;
  at?: Date | undefined;
}

export interface AdminApiRuleTryMessageInput extends AdminApiRuleTryInput {
  newcomer: boolean;
  /** 当作已经违规过几次。 */
  offenses: number;
}

/** 一句话发到群里会怎么处理。 */
export interface AdminApiRuleTryMessageResult {
  /** `pass` 不处理 / `review` 只记一条转人工 / `punish` 会处理。 */
  outcome: "pass" | "review" | "punish";
  /** 处理动作的中文，例如「撤回消息 + 禁言 10 分钟」；`punish` 才有。 */
  handling: string;
  /** 命中了什么，或为什么不处理。 */
  reasons: string[];
  /** 单条试不出来、或和人有关的限制。 */
  notes: string[];
  /** 用的是哪个时段的规则；平时的规则时缺省。 */
  schedule?: string | undefined;
}

/** 这样回答入群问题会怎么处理。 */
export interface AdminApiRuleTryJoinResult {
  action: "approve" | "reject" | "manual";
  /** 从回答里认出来的内容。 */
  recognized: Array<{ label: string; value: string }>;
  /** 缺少或不符合的要求。 */
  missing: string[];
  /** 为什么这样处理。 */
  reasons: string[];
  /** 会发给申请人的拒绝理由；不拒绝时为空串。 */
  rejectReason: string;
  schedule?: string | undefined;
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
  /** 改动记录（本群 130 / 全局 240）：里面有关键词原文。 */
  ruleHistory?: ((groupId: string) => Promise<AdminApiRuleHistoryView>) | undefined;
  /** 试一试（本群 120 / 全局 240）：没有任何副作用，输入不保存。 */
  tryRuleMessage?:
    | ((input: AdminApiRuleTryMessageInput) => Promise<AdminApiRuleTryMessageResult>)
    | undefined;
  tryRuleJoin?:
    | ((input: AdminApiRuleTryInput) => Promise<AdminApiRuleTryJoinResult>)
    | undefined;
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
   * 与指令层「恢复本页继承 / 恢复全部继承」同一套存储方法；会一次清掉很多项，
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
  /** 把一条改动改回去；后来又改过的字段不动，如实列出来。门槛同 `PUT /api/rules`。 */
  revertRuleChange(input: {
    groupId: string;
    changeId: string;
    actorId: string;
  }): Promise<AdminApiRuleRevertResult>;
}
