<script setup lang="ts">
import { ref, watch } from "vue";

import AppIcon from "@/components/AppIcon.vue";
import {
  MAX_QUESTIONS,
  toDrafts,
  toText,
  type QuestionDraft,
} from "@/views/activities/questionDraft";

/** 题目编辑（报名附加问题、收集表共用）：一行一道题，合成 `/activity set questions` 的写法交给上层保存。 */
const props = withDefaults(
  defineProps<{ current: string; disabled: boolean; max?: number }>(),
  { max: MAX_QUESTIONS },
);
const value = defineModel<string>({ required: true });

const blank = (): QuestionDraft => ({ label: "", options: "", optional: false });
const rows = ref<QuestionDraft[]>([]);

watch(
  () => props.current,
  (current) => {
    const drafts = toDrafts(current);
    rows.value = drafts.length > 0 ? drafts : [blank()];
  },
  { immediate: true },
);
watch(rows, (drafts) => (value.value = toText(drafts)), { deep: true, immediate: true });
</script>

<template>
  <div class="questions">
    <div v-for="(row, index) in rows" :key="index" class="question">
      <input
        v-model="row.label"
        :aria-label="`第 ${index + 1} 题`"
        maxlength="20"
        placeholder="题目，例如：组别"
        :disabled="disabled"
      />
      <input
        v-model="row.options"
        :aria-label="`第 ${index + 1} 题的选项`"
        placeholder="选项用 / 分隔；留空则为填空题"
        :disabled="disabled"
      />
      <label class="optional">
        <input v-model="row.optional" type="checkbox" :disabled="disabled" />
        选填
      </label>
      <button
        type="button"
        class="link square"
        :aria-label="`删除第 ${index + 1} 题`"
        :disabled="disabled"
        @click="rows.splice(index, 1)"
      >
        <AppIcon name="close" />
      </button>
    </div>
    <button
      v-if="rows.length < max"
      type="button"
      class="link"
      :disabled="disabled"
      @click="rows.push(blank())"
    >
      添加题目
    </button>
    <p class="muted-text">
      <slot name="hint">删除全部题目并保存后，报名时不再提问。</slot>请勿收集身份证号、银行卡号等信息。
    </p>
  </div>
</template>

<style scoped>
.questions {
  display: grid;
  flex: 1 1 100%;
  justify-items: start;
  gap: 8px;
}

.question {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.question > input {
  flex: 1 1 140px;
  min-width: 0;
}

.question > input + input {
  flex-grow: 2;
}

.optional {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

/* 手机上一道题占两行：题目 + 选填 + 删除，选项单独一行 */
@media (max-width: 640px) {
  .question {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
  }

  .question > input {
    width: 100%;
    min-width: 0;
  }

  .question > input + input {
    grid-row: 2;
    grid-column: 1 / -1;
  }
}
</style>
