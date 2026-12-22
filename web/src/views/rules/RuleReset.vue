<script setup lang="ts">
import { ref } from "vue";

import { adminApi } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import { useTask } from "@/composables/useTask";
import { ruleLabel } from "@/views/rules/ruleFields";
import type { RulesPage } from "@/views/rules/useRulesPage";

/**
 * 整群恢复继承：清空本群全部设置、回到全局默认，**不可逆**，要二次确认。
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
            ? "全局规则改回内置默认值，没有单独设置的群会一起变。"
            : `删掉这个群单独设置的 ${page.overriddenFields.length} 项，全部改用全局默认。`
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
      <b>不可逆</b>：{{ page.groupName }}的全部设置会清空，要用回来只能逐项重新填。
    </p>
    <p v-if="page.isGlobal">所有没有单独设置的群会立刻跟着变。</p>
    <p v-else-if="page.overriddenFields.length > 0">
      会清掉：{{ page.overriddenFields.map(ruleLabel).join("、") }}。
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
