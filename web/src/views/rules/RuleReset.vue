<script setup lang="ts">
import { ref } from "vue";

import { adminApi } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import { useTask } from "@/composables/useTask";
import type { RulesPage } from "@/views/rules/useRulesPage";

/**
 * 恢复继承（字段级 / 整群）：清掉本群覆盖、回落到全局默认，**不可逆**，两条都要二次确认。
 *
 * 字段级做的是「全部已覆盖字段」而不是让用户再勾一遍：这个页面上「恢复继承」的心智就是
 * 「把本群改过的都退回默认」，逐字段的精细操作在机器人 `/rules reset` 里也有；
 * 提交前弹窗把字段名单列出来，避免误点。
 */
const props = defineProps<{ page: RulesPage }>();

const confirmingFields = ref(false);
const confirmingAll = ref(false);
const { pending: fieldsBusy, run: runFields } = useTask((text) => props.page.fail(text));
const { pending: allBusy, run: runAll } = useTask((text) => props.page.fail(text));

async function confirmResetFields(): Promise<void> {
  const fields = props.page.overriddenFields;
  if (fields.length === 0 || !props.page.canWrite) {
    return;
  }
  await runFields(async () => {
    const result = await adminApi.resetRuleFields(props.page.groupId, fields);
    confirmingFields.value = false;
    await props.page.applyReset(result.message, result.overriddenFields);
  });
}

async function confirmResetAll(): Promise<void> {
  if (!props.page.canWrite) {
    return;
  }
  await runAll(async () => {
    const result = await adminApi.resetRuleGroup(props.page.groupId);
    confirmingAll.value = false;
    await props.page.applyReset(result.message, result.overriddenFields);
  });
}
</script>

<template>
  <template v-if="page.view">
    <h2 class="section-title">恢复继承</h2>
    <p class="hint">
      「恢复继承」= 删掉本{{ page.isGlobal ? "全局" : "群" }}的覆盖，让字段回落到<b>全局默认</b>。
      字段级只清下面列出的字段；整群那条会清空<b>全部</b>覆盖，<b>不可逆</b>。
    </p>
    <div class="toolbar">
      <button
        type="button"
        :disabled="
          fieldsBusy || !page.canWrite || page.overriddenFields.length === 0
        "
        :title="
          !page.canWrite
            ? page.writeDisabledReason
            : page.overriddenFields.length === 0
              ? '没有覆盖字段可恢复：这个群全部继承默认值'
              : `把 ${page.overriddenFields.length} 个已覆盖字段恢复成全局默认`
        "
        @click="confirmingFields = true"
      >
        恢复字段继承
      </button>
      <button
        type="button"
        class="danger"
        :disabled="allBusy || !page.canWrite"
        :title="
          page.canWrite
            ? '清空本群全部覆盖（不可逆，提交前二次确认）'
            : page.writeDisabledReason
        "
        @click="confirmingAll = true"
      >
        恢复全部继承
      </button>
    </div>
  </template>

  <!-- 恢复字段继承：把要清的字段名单列出来，避免误点 -->
  <ModalDialog
    :open="confirmingFields"
    title="恢复字段继承？"
    :busy="fieldsBusy"
    :error="page.error"
    confirm-text="确认恢复"
    @close="confirmingFields = false"
    @confirm="confirmResetFields"
  >
    <p class="hint">
      {{ page.groupName }} · 将要清掉这些字段的覆盖：
      <code>{{ page.overriddenFields.join("、") || "—" }}</code>
    </p>
    <p class="hint">
      清掉后它们回落到<b>全局默认</b>；这是<b>不可逆</b>的（要改回来自定义值只能再写一次）。
      机器人侧的指令层同样有字段级恢复。
    </p>
  </ModalDialog>

  <!-- 恢复全部继承：清空该群所有覆盖，危险动作必须写清后果 -->
  <ModalDialog
    :open="confirmingAll"
    title="恢复全部继承？"
    danger
    :busy="allBusy"
    :error="page.error"
    confirm-text="不可逆：确认清空"
    @close="confirmingAll = false"
    @confirm="confirmResetAll"
  >
    <p class="hint">
      {{ page.groupName }} · <b>不可逆</b>：清空本{{ page.isGlobal ? "全局" : "群" }}全部覆盖，
      所有字段回落到全局默认。
    </p>
    <p v-if="page.isGlobal" class="hint">
      全局规则会回到种子默认值，所有没有自己覆盖的群都会立刻跟着变。
    </p>
    <p v-else class="hint">
      当前有 {{ page.overriddenFields.length }} 个字段在覆盖
      {{ page.overriddenFields.length > 0 ? `（${page.overriddenFields.join("、")}）` : "" }}，
      清空后需要重新配置才能恢复。
    </p>
  </ModalDialog>
</template>
