import { computed, reactive, ref } from "vue";

import {
  adminApi,
  type AdminApiRuleFieldState,
  type AdminApiRuleOverridesView,
  type AdminApiRulesView,
} from "@/api/admin";
import { useTask } from "@/composables/useTask";
import { GLOBAL_GROUP_ID } from "@/lib/entity";
import { errorText } from "@/lib/errors";
import { describeRuleText, ruleField, ruleValueToText } from "@/views/rules/ruleFields";
import { GROUP_ADMIN_LEVEL, useSessionStore } from "@/stores/session";

/**
 * 规则页各区块共用的状态：选中的群、规则视图、覆盖率总览、门槛与回执。
 *
 * 由 `RulesView` 创建一次，作为 `page` 传给各区块；区块只读它的字段、
 * 改动一律走它的方法（`load` / `succeed` / `fail` …）。
 */
export function useRulesPage() {
  const session = useSessionStore();

  const groupId = ref("");
  const view = ref<AdminApiRulesView | null>(null);
  const error = ref("");
  const notice = ref("");

  function fail(text: string): void {
    error.value = text;
  }

  const isGlobal = computed(() => groupId.value === GLOBAL_GROUP_ID);
  /** 群选择器的展示文本：`__default__` →「全局默认」，其余走群号 → 短码（`value` 仍是内部 id）。 */
  function groupLabel(id: string): string {
    return id === GLOBAL_GROUP_ID ? "全局默认" : session.groupLabelIn(id);
  }
  const groupName = computed(() =>
    groupId.value === "" ? "" : groupLabel(groupId.value),
  );

  /** 改字段的界面门槛：本群群管理员 130（平台档折算后够也行）。 */
  const canEdit = computed(
    () => groupId.value !== "" && session.levelIn(groupId.value) >= GROUP_ADMIN_LEVEL,
  );
  /** 关键词 / 恢复继承的界面门槛：同上，但全局（`__default__`）只有平台超管 240。 */
  const canWrite = computed(
    () => canEdit.value && (!isGlobal.value || session.isSuperAdmin),
  );
  const writeDisabledReason = computed((): string => {
    if (groupId.value === "") {
      return "先选一个群";
    }
    if (isGlobal.value && !session.isSuperAdmin) {
      return "改全局规则需要平台超管（240）";
    }
    return "改规则需要本群群管理员（130）";
  });

  /**
   * 「哪些字段在覆盖」以服务端返回为准：恢复继承后先用回执里的 `overriddenFields`
   * 盖住（不必再等一次读请求，标记立刻变对），重新拉取后丢掉。
   */
  const receiptFields = ref<string[] | null>(null);
  const overriddenFields = computed((): string[] =>
    receiptFields.value ??
    // 覆盖行里带着 `groupId` 本身，它不是规则字段
    Object.keys(view.value?.override ?? {})
      .filter((field) => field !== "groupId")
      .sort(),
  );

  /** 某字段的当前取值：**本群覆盖优先，其次生效配置**；都没有 = `undefined`。 */
  function valueOf(name: string): unknown {
    const own = view.value?.override?.[name];
    return own !== undefined ? own : view.value?.effective?.[name];
  }

  /** 某字段平时的值，写成给人看的话。 */
  function textOf(name: string): string {
    const def = ruleField(name);
    return def ? describeRuleText(def, ruleValueToText(def, valueOf(name))) : "";
  }

  function fieldState(name: string): AdminApiRuleFieldState {
    return { own: overriddenFields.value.includes(name), value: valueOf(name) };
  }

  const { pending: loading, run: runLoad } = useTask((text) => {
    view.value = null;
    fail(text);
  });

  async function load(): Promise<void> {
    const group = groupId.value;
    if (groupId.value === "") {
      return;
    }
    if (isGlobal.value && !session.isSuperAdmin) {
      fail("全局规则需要平台超级管理员。");
      view.value = null;
      return;
    }
    await runLoad(async () => {
      const result = await adminApi.rules(group);
      // 加载途中又换了群：旧群的结果不能盖到新群上
      if (group !== groupId.value) {
        return;
      }
      view.value = result;
      receiptFields.value = null;
      error.value = "";
    });
  }

  // —— 覆盖率总览（只读，平台超管 240）：哪些群覆盖了哪些字段
  const overrides = ref<AdminApiRuleOverridesView | null>(null);
  const overridesError = ref("");

  async function loadOverrides(): Promise<void> {
    if (!session.isSuperAdmin) {
      return;
    }
    try {
      overrides.value = await adminApi.ruleOverrides();
      overridesError.value = "";
    } catch (err) {
      overrides.value = null;
      overridesError.value = errorText(err);
    }
  }

  /** 恢复继承成功：显示回执、立刻刷新覆盖标记，再重新拉取。 */
  async function applyReset(message: string, remaining: string[]): Promise<void> {
    notice.value = message;
    receiptFields.value = [...remaining];
    error.value = "";
    await load();
  }

  /** 保存成功：显示回执并重新拉取，改动记录也会跟着刷新。 */
  async function saved(message: string): Promise<void> {
    notice.value = message;
    error.value = "";
    await load();
    await loadOverrides();
  }

  /** 换群：上一个群的回执与本地标记都不该跟着搬过去。 */
  function clearReceipts(): void {
    notice.value = "";
    receiptFields.value = null;
  }

  return reactive({
    groupId,
    view,
    loading,
    error,
    notice,
    isGlobal,
    groupName,
    canEdit,
    canWrite,
    writeDisabledReason,
    overriddenFields,
    overrides,
    overridesError,
    valueOf,
    textOf,
    fieldState,
    fail,
    load,
    loadOverrides,
    applyReset,
    saved,
    clearReceipts,
    /** 写操作的成功回执。 */
    succeed: (message: string): void => {
      notice.value = message;
    },
    clearError: (): void => {
      error.value = "";
    },
  });
}

export type RulesPage = ReturnType<typeof useRulesPage>;
