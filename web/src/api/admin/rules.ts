import type { AdminApiEntityRef } from "@/api/admin/shared";
import { api } from "@/api/client";
import { query } from "@/api/query";

/** 群规则：查看、单项 / 多项修改、关键词、恢复继承、覆盖率总览。 */

export interface AdminApiRulesView {
  groupId: string;
  /** 群展示信息；全局默认群的 `officialId` 是 `__default__`。 */
  group: AdminApiEntityRef;
  override: Record<string, unknown> | null;
  settings: Array<{ key: string; value: string }>;
  /** 合并全局默认后的生效配置（只读巡检模式不提供）。 */
  effective?: Record<string, unknown>;
  /** 现在正在用的时段；不在任何时段里时缺省。 */
  activeSchedule?: { time: string; rules: Record<string, unknown> };
}

/** 一个字段的状态：`own` = 单独设置的，否则是继承来的；`value` 是当时生效的值。 */
export interface AdminApiRuleFieldState {
  own: boolean;
  value: unknown;
}

export interface AdminApiRuleHistoryItem {
  changeId: string;
  at: string;
  actorId: string;
  actor?: AdminApiEntityRef;
  /** 这一条是把哪条改动改回去。 */
  revertOf?: string;
  fields: Array<{
    field: string;
    label: string;
    before: AdminApiRuleFieldState;
    after: AdminApiRuleFieldState;
  }>;
  /** 现在改回去会怎样：会改的字段，和后来又改过、不会动的字段。 */
  revert: {
    targets: Array<{ field: string; to: AdminApiRuleFieldState }>;
    conflicts: string[];
  };
}

/** 试一试的公共输入；`day`（0 = 周日）和 `time` 要一起给，都不给就是现在。 */
export interface AdminApiRuleTryInput {
  text: string;
  day?: number;
  time?: string;
}

export interface AdminApiRuleTryMessageResult {
  outcome: "pass" | "review" | "punish";
  handling: string;
  reasons: string[];
  notes: string[];
  schedule?: string;
}

export interface AdminApiRuleTryJoinResult {
  action: "approve" | "reject" | "manual";
  recognized: Array<{ label: string; value: string }>;
  missing: string[];
  reasons: string[];
  rejectReason: string;
  schedule?: string;
}

/** 一次改多项里单条字段的 diff（生效值的 旧值 → 新值）。 */
export interface AdminApiRuleChange {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface AdminApiRuleUpdateResult {
  groupId: string;
  locale: "global" | "group";
  fields: string[];
  /** 逐字段 diff（单字段也是长度 1）：界面用它做「改了什么」的回执。 */
  changes: AdminApiRuleChange[];
  message: string;
}

/** 覆盖率总览的一行（`GET /api/rules/overrides`，平台超管 240）。 */
export interface AdminApiRuleOverrideItem {
  groupId: string;
  group: AdminApiEntityRef;
  /** 该群显式覆盖的字段（按持久化顺序）。 */
  fields: string[];
  /** 字段展示名（与 `fields` 一一对应）。 */
  labels: string[];
  fieldCount: number;
}

export interface AdminApiRuleOverridesView {
  items: AdminApiRuleOverrideItem[];
  totalGroups: number;
  totalFields: number;
}

/** 规则关键词批量增删的结果。 */
export interface AdminApiRuleKeywordsResult {
  /** 改完之后的**完整**关键词表（已 trim、去重、排序）。 */
  keywords: string[];
  added: string[];
  removed: string[];
  /** 被跳过的词与原因（已存在 / 不存在 / 超长 / 空）—— 界面要如实显示。 */
  skipped: Array<{ word: string; reason: string }>;
  message: string;
}

/** 恢复继承（字段级 / 整群）的结果。 */
export interface AdminApiRuleResetResult {
  groupId: string;
  scope: "fields" | "all";
  fields: string[];
  /** 清完之后仍在覆盖的字段（界面据此刷新「覆盖中」标记）。 */
  overriddenFields: string[];
  message: string;
}

export const rulesApi = {
  /** 改动记录（本群群管理员 130），从新到旧。 */
  ruleHistory: (groupId: string): Promise<{ items: AdminApiRuleHistoryItem[] }> =>
    api.get<{ items: AdminApiRuleHistoryItem[] }>(
      `/api/rules/history${query({ group: groupId })}`,
    ),

  /** 把一条改动改回去；后来又改过的字段不动。 */
  revertRuleChange: (group: string, changeId: string): Promise<{ message: string }> =>
    api.post<{ message: string }>("/api/rules/revert", { group, changeId }),

  /** 试一试：只判断、不处理，输入不保存。 */
  tryRuleMessage: (
    group: string,
    input: AdminApiRuleTryInput & { newcomer: boolean; offenses: number },
  ): Promise<AdminApiRuleTryMessageResult> =>
    api.post<AdminApiRuleTryMessageResult>("/api/rules/try", {
      group,
      kind: "message",
      ...input,
    }),
  tryRuleJoin: (
    group: string,
    input: AdminApiRuleTryInput,
  ): Promise<AdminApiRuleTryJoinResult> =>
    api.post<AdminApiRuleTryJoinResult>("/api/rules/try", {
      group,
      kind: "join",
      ...input,
    }),

  rules: (groupId: string): Promise<AdminApiRulesView> =>
    api.get<AdminApiRulesView>(`/api/rules${query({ group: groupId })}`),

  updateRule: (
    group: string,
    field: string,
    value: string,
  ): Promise<AdminApiRuleUpdateResult> =>
    api.put<AdminApiRuleUpdateResult>("/api/rules", { group, field, value }),

  /**
   * 一次改多项（平台超管 / 本群群管理员 130）。
   *
   * 服务端**先全部解析、再落库**：任一项不合法整体 400（不写半套）；
   * 回执带逐字段 diff（旧值 → 新值），界面拿它做回执。
   */
  updateRules: (
    group: string,
    updates: Array<{ field: string; value: string }>,
  ): Promise<AdminApiRuleUpdateResult> =>
    api.put<AdminApiRuleUpdateResult>("/api/rules", { group, updates }),

  /** 规则覆盖率总览（平台超管 240）：哪些群覆盖了哪些字段。 */
  ruleOverrides: (): Promise<AdminApiRuleOverridesView> =>
    api.get<AdminApiRuleOverridesView>("/api/rules/overrides"),

  /** 规则关键词逐条增删（可批量；单个词失败只进 skipped，不整批失败）。 */
  ruleKeywords: (
    group: string,
    action: "add" | "remove",
    words: string[],
  ): Promise<{ ok: boolean } & AdminApiRuleKeywordsResult> =>
    api.post<{ ok: boolean } & AdminApiRuleKeywordsResult>(
      "/api/rules/keywords",
      { group, action, words },
    ),

  /** 恢复继承：字段级（`fields`）或整群（`resetRuleGroup`）—— 界面要二次确认。 */
  resetRuleFields: (
    group: string,
    fields: string[],
  ): Promise<{ ok: boolean } & AdminApiRuleResetResult> =>
    api.post<{ ok: boolean } & AdminApiRuleResetResult>(
      "/api/rules/reset-fields",
      { group, fields },
    ),

  resetRuleGroup: (
    group: string,
  ): Promise<{ ok: boolean } & AdminApiRuleResetResult> =>
    api.post<{ ok: boolean } & AdminApiRuleResetResult>("/api/rules/reset", {
      group,
    }),
};
