<script setup lang="ts">
import { ref } from "vue";

import { adminApi } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import { useTask } from "@/composables/useTask";
import { ruleLabel } from "@/views/rules/ruleFields";
import type { RulesPage } from "@/views/rules/useRulesPage";

/**
 * 整群恢复继承：清空本群全部设置、回到全局默认，要二次确认。
 * 只恢复某一项用字段旁边的「恢复」（`RuleFieldEditor.vue`）。
 */
const props = defineProps<{ page: RulesPage }>();

const confirming = ref(false);
const { pending: busy, run } = useTask((text) => props.page.fail(text));

async function confirmReset(): Promise<void> {
  if (!props.page.canWrite) {
    return;
  }
  await run(async () => {
    const result = await adminApi.resetRuleGroup(props.page.groupId);
    confirming.value = false;
    await props.page.applyReset(result.message, result.overriddenFields);
    await props.page.loadOverrides();
  });
}
</script>

<template>
  <section v-if="page.view" class="panel pad reset">
    <div>
      <h2 class="panel-title">全部恢复默认</h2>
      <p class="hint">
        {{
          page.isGlobal
            ? "全局规则恢复为内置默认值，未单独设置的群将同步变更。"
            : `删除该群单独设置的 ${page.overriddenFields.length} 项，全部使用全局默认。`
        }}
      </p>
    </div>
    <button
      type="button"
      class="link danger"
      :disabled="busy || !page.canWrite || (!page.isGlobal && page.overriddenFields.length === 0)"
      :title="page.canWrite ? '' : page.writeDisabledReason"
      @click="confirming = true"
    >
      全部恢复默认
    </button>
  </section>

  <ModalDialog
    :open="confirming"
    title="全部恢复默认？"
    danger
    :busy="busy"
    :error="page.error"
    confirm-text="确认清空"
    @close="confirming = false"
    @confirm="confirmReset"
  >
    <p>
      {{ page.groupName }}的全部设置将清空。如需还原，可在「改动记录」中操作。
    </p>
    <p v-if="page.isGlobal">所有未单独设置的群将立即同步变更。</p>
    <p v-else-if="page.overriddenFields.length > 0">
      将清除：{{ page.overriddenFields.map(ruleLabel).join("、") }}。
    </p>
  </ModalDialog>
</template>

<style scoped>
.reset {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 20px;
}
</style>
